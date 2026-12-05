import { createHmac } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyTelegram } from '../telegram.js';

test('Telegram verifies signed data and rejects edited, stale or malformed login data', () => {
  const token = 'test-fixture';
  const now = 1900000000000;
  const params = new URLSearchParams({
    user: JSON.stringify({ id: 100, first_name: 'Аня' }),
    auth_date: String(now / 1000),
    query_id: 'fixture',
  });
  params.sort();
  const data = [...params].map(([key, value]) => key + '=' + value).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', secret).update(data).digest('hex'));
  const signed = params.toString();
  assert.equal(verifyTelegram(signed, token, now).id, 100);
  assert.equal(verifyTelegram(signed.replace('fixture', 'edited'), token, now), null);
  assert.equal(verifyTelegram(signed + '&auth_date=0', token, now), null);
  const duplicateHash = new URLSearchParams(signed);
  duplicateHash.append('hash', duplicateHash.get('hash'));
  assert.equal(verifyTelegram(duplicateHash.toString(), token, now), null);
  assert.equal(verifyTelegram(signed, token, now + 7200000), null);
});
