import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { makeServer } from '../server.js';

test('static assets support compression and conditional requests while API responses remain private', async (t) => {
  const server = makeServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const css = base + '/style.css';
  const plain = await fetch(css, { headers: { 'Accept-Encoding': 'gzip;q=0, *;q=1' } });
  const compressed = await fetch(css, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(plain.status, 200);
  assert.equal(compressed.status, 200);
  assert.equal(plain.headers.get('Content-Encoding'), null);
  assert.equal(compressed.headers.get('Content-Encoding'), 'gzip');
  assert.equal(compressed.headers.get('Vary'), 'Accept-Encoding');
  assert.notEqual(compressed.headers.get('ETag'), plain.headers.get('ETag'));
  assert(Number(compressed.headers.get('Content-Length')) < Number(plain.headers.get('Content-Length')));
  assert.equal(await plain.text(), await compressed.text());

  const cached = await fetch(css, {
    headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': 'W/' + compressed.headers.get('ETag') },
  });
  assert.equal(cached.status, 304);
  assert.equal(await cached.text(), '');
  const head = await fetch(css, { method: 'HEAD', headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('ETag'), compressed.headers.get('ETag'));
  assert.equal(await head.text(), '');

  const api = await fetch(base + '/api/config');
  assert.equal(api.headers.get('Cache-Control'), 'no-store');
  await api.json();
});
