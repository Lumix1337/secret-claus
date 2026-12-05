import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeServer } from '../server.js';

test('email registration, scrypt password hashing, login, logout, and account wipe', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'santa-auth-test-'));
  const databasePath = join(directory, 'game.sqlite');
  const server = makeServer({ databasePath, demo: false });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';

  async function request(path, token, method = 'GET', body, status = 200) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }

  const config = await request('/config');
  assert.equal(config.emailAuth, true);
  assert.equal(config.google, false);

  await request('/auth/register', null, 'POST', { name: 'Алиса', email: 'bad-email', password: 'password123' }, 400);
  await request('/auth/register', null, 'POST', { name: 'Алиса', email: 'alice@example.com', password: '123' }, 400);

  const registered = await request('/auth/register', null, 'POST', {
    name: 'Алиса', email: 'Alice@Example.com', password: 'secret-password', locale: 'kk',
  });
  assert.equal(registered.player.name, 'Алиса');
  assert.ok(registered.token);

  // Password must be hashed with scrypt, never stored in plaintext.
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = db.prepare('SELECT identity, passwordHash, locale FROM players WHERE id = ?').get(registered.player.id);
    assert.equal(row.identity, 'email:alice@example.com');
    assert.equal(row.locale, 'kk');
    assert.ok(row.passwordHash.startsWith('scrypt:'));
    assert.ok(!row.passwordHash.includes('secret-password'));
  } finally {
    db.close();
  }

  // Duplicate email is rejected case-insensitively.
  await request('/auth/register', null, 'POST', {
    name: 'Другая', email: 'alice@example.com', password: 'another-password',
  }, 409);

  // Wrong password rejected; valid password issues a fresh session.
  await request('/auth/login', null, 'POST', { email: 'alice@example.com', password: 'wrong-password' }, 401);
  const loggedIn = await request('/auth/login', null, 'POST', { email: 'ALICE@example.com', password: 'secret-password' });
  assert.equal(loggedIn.player.id, registered.player.id);

  // Logout revokes only the current token.
  await request('/auth/logout', loggedIn.token, 'POST');
  await request('/profile?summary=1', loggedIn.token, 'GET', undefined, 401);
  assert.equal((await request('/profile?summary=1', registered.token)).id, registered.player.id);

  // Deleting account wipes passwordHash and identity so credentials stop working.
  await request('/profile', registered.token, 'DELETE');
  await request('/auth/login', null, 'POST', { email: 'alice@example.com', password: 'secret-password' }, 401);
  const dbAfter = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const row = dbAfter.prepare('SELECT identity, passwordHash, deleted FROM players WHERE id = ?').get(registered.player.id);
    assert.equal(row.deleted, 1);
    assert.equal(row.identity, null);
    assert.equal(row.passwordHash, null);
  } finally {
    dbAfter.close();
  }
});

test('Google OAuth start, callback, one-time authCode exchange, app deep link, and Capacitor CORS', async (t) => {
  const server = makeServer({
    databasePath: ':memory:',
    demo: false,
    publicUrl: 'https://santa.example.com',
    googleClientId: 'google-client-id',
    googleClientSecret: 'google-client-secret',
    googleExchange: async ({ code, redirectUri }) => {
      assert.equal(redirectUri, 'https://santa.example.com/api/auth/google/callback');
      if (code === 'valid-web-code') return { sub: 'g-1001', name: 'Дамир', email: 'damir@gmail.com' };
      if (code === 'valid-app-code') return { sub: 'g-1002', name: 'Айгерим', email: 'aigerim@gmail.com' };
      throw new Error('bad code');
    },
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  // Capacitor CORS preflight and allowlist check.
  const preflight = await fetch(origin + '/api/config', {
    method: 'OPTIONS',
    headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost');

  const configResponse = await fetch(origin + '/api/config', { headers: { Origin: 'https://localhost' } });
  assert.equal(configResponse.headers.get('access-control-allow-origin'), 'https://localhost');
  const config = await configResponse.json();
  assert.equal(config.google, true);

  // Web Google OAuth flow.
  const webStart = await fetch(origin + '/api/auth/google/start?platform=web&invite=SNOW26', { redirect: 'manual' });
  assert.equal(webStart.status, 302);
  const webGoogleUrl = new URL(webStart.headers.get('location'));
  assert.equal(webGoogleUrl.origin, 'https://accounts.google.com');
  assert.equal(webGoogleUrl.searchParams.get('client_id'), 'google-client-id');
  const webState = webGoogleUrl.searchParams.get('state');
  assert.ok(webState);

  const webCallback = await fetch(origin + '/api/auth/google/callback?code=valid-web-code&state=' + encodeURIComponent(webState), {
    redirect: 'manual',
  });
  assert.equal(webCallback.status, 302);
  const webReturn = new URL(webCallback.headers.get('location'), 'https://santa.example.com');
  assert.equal(webReturn.pathname, '/');
  assert.equal(webReturn.searchParams.get('invite'), 'SNOW26');
  const webAuthCode = webReturn.searchParams.get('authCode');
  assert.ok(webAuthCode);

  const sessionRes = await fetch(origin + '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCode: webAuthCode, locale: 'ru' }),
  });
  assert.equal(sessionRes.status, 200);
  const session = await sessionRes.json();
  assert.equal(session.player.name, 'Дамир');
  assert.ok(session.token);

  // authCode is strictly single-use.
  const replay = await fetch(origin + '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCode: webAuthCode }),
  });
  assert.equal(replay.status, 401);

  // Mobile Capacitor Android deep-link flow.
  const appStart = await fetch(origin + '/api/auth/google/start?platform=app', { redirect: 'manual' });
  assert.equal(appStart.status, 302);
  const appState = new URL(appStart.headers.get('location')).searchParams.get('state');
  const appCallback = await fetch(origin + '/api/auth/google/callback?code=valid-app-code&state=' + encodeURIComponent(appState), {
    redirect: 'manual',
  });
  assert.equal(appCallback.status, 302);
  const appLocation = appCallback.headers.get('location');
  assert.ok(appLocation.startsWith('secretclaus://auth?authCode='));
  const appAuthCode = new URL(appLocation).searchParams.get('authCode');
  const appSession = await (await fetch(origin + '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authCode: appAuthCode }),
  })).json();
  assert.equal(appSession.player.name, 'Айгерим');
});
