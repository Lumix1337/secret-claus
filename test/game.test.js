import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeServer } from '../server.js';

const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCEAUq3/9k=', 'base64');
const jpegComment = Buffer.alloc(40004, 0x61);
jpegComment.writeUInt16BE(0xfffe, 0);
jpegComment.writeUInt16BE(jpegComment.length - 2, 2);
const photo = 'data:image/jpeg;base64,' + Buffer.concat([tinyJpeg.subarray(0, 2), jpegComment, tinyJpeg.subarray(2)]).toString('base64');

test('invited players can complete an anonymous exchange with the organizer', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'santa-game-test-'));
  const databasePath = join(directory, 'game.sqlite');
  const server = makeServer({ databasePath, demo: true, token: 'notification-test', botUsername: 'test_bot' });
  const pendingUploads = new Set();
  t.after(async () => {
    for (const release of pendingUploads) release();
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';

  async function request(path, token, method = 'GET', body, status = 200, locale = 'ru') {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Santa-Language': locale, ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }

  async function beginSaving(path, token, fields) {
    const remaining = Promise.withResolvers();
    const arrived = new Promise((resolve) => {
      server.once('request', (incoming) => incoming.once('data', resolve));
    });
    pendingUploads.add(remaining.resolve);
    const payload = JSON.stringify(fields);
    async function* body() {
      yield payload.slice(0, 1);
      await remaining.promise;
      yield payload.slice(1);
    }
    const response = fetch(base + path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: body(), duplex: 'half',
    });
    await arrived;
    return async () => {
      remaining.resolve();
      pendingUploads.delete(remaining.resolve);
      return response;
    };
  }

  const [host, second, third, outsider] = await Promise.all([0, 1, 2, 3].map((demo) =>
    request('/session', null, 'POST', { demo })));
  await request('/profile/language', host.token, 'PUT', { locale: 'kk' });
  assert.equal((await request('/profile', host.token)).locale, 'kk');
  const nextSession = await request('/session', null, 'POST', { demo: 0 });
  assert.equal((await request('/profile', nextSession.token)).locale, 'kk');
  const drawAt = new Date(Date.now() + 86400000).toISOString();
  const giftAt = new Date(Date.now() + 86400000 * 2).toISOString();
  await request('/rooms', host.token, 'POST', {
    title: 'Игра без даты жеребьёвки', budget: 10000, currency: 'KZT', drawAt: null, giftAt,
  }, 400);
  const players = [host, second, third];
  const { id } = await request('/rooms', host.token, 'POST', {
    title: 'Проверка обмена', budget: 10000, currency: 'KZT',
    drawAt, giftAt, drawDay: drawAt.slice(0, 10), giftDay: giftAt.slice(0, 10),
  });
  const path = '/rooms/' + id;
  assert.equal((await request(path, host.token)).outcome, null);
  await request(path + '/status', host.token, 'PUT', { status: 'received' }, 409);
  await request(path + '/outcome', host.token, 'PUT', { outcome: 'completed' }, 409);
  const { code, drawDay, giftDay } = await request(path, host.token);
  assert.equal(drawDay, drawAt.slice(0, 10));
  assert.equal(giftDay, giftAt.slice(0, 10));
  await request('/join', second.token, 'POST', { code });
  await request('/join', third.token, 'POST', { code });
  assert.equal((await request(path, outsider.token, 'GET', undefined, 404, 'en')).error, 'Game not found.');
  assert.equal((await request(path, outsider.token, 'GET', undefined, 404, 'kk')).error, 'Ойын табылмады.');
  await request(path + '/draw', second.token, 'POST', undefined, 403);

  const exception = { first: host.player.id, second: second.player.id };
  await request(path + '/exclusions', host.token, 'PUT', exception);
  await request(path + '/draw', host.token, 'POST', undefined, 409);
  await request(path + '/exclusions', host.token, 'DELETE', exception);
  const hostWishlist = { items: [{ title: 'Личный список', photo }], avoid: '' };
  for (const [hero, accessory] of [
    ['rabbit', 'glasses'], ['cat', 'mustache'], ['deer', 'bow'], ['owl', 'earmuffs'], ['owl', 'crown'],
  ]) {
    const avatar = { hero, color: 'mint', accessory };
    await request('/profile', host.token, 'PUT', { name: host.player.name, avatar, wishlist: hostWishlist });
    assert.deepEqual((await request('/profile', host.token)).avatar, avatar);
  }
  assert.equal((await request('/profile', host.token)).wishlist.items[0].photo, photo);
  const avatar = { hero: 'fox', color: 'gold', accessory: 'glasses' };
  await Promise.all([
    request('/profile', host.token, 'PATCH', { name: host.player.name, avatar }),
    request('/profile/wishlist', host.token, 'PUT', { ...hostWishlist, avoid: 'Без книг' }),
  ]);
  const summary = await request('/profile?summary=1', host.token);
  assert.deepEqual(summary.avatar, avatar);
  assert.equal(Object.hasOwn(summary, 'wishlist'), false);
  assert.deepEqual((await request('/profile', host.token)).wishlist.items.map(({ photo }) => photo), [photo]);
  assert.equal((await request('/profile', host.token)).wishlist.avoid, 'Без книг');
  assert.equal((await request(path + '/wishlist', host.token)).items[0].photo, photo);
  await request(path + '/wishlist', host.token, 'PUT', {
    items: [{ title: 'Неподходящий формат', photo: 'data:image/svg+xml;base64,PHN2Zz4=' }],
  }, 400);
  await request(path + '/wishlist', host.token, 'PUT', {
    items: [{ title: 'Книга', url: 'https://example.com:70000/book' }],
  }, 400);
  await Promise.all(players.map(({ token, player }) => request(path + '/wishlist', token, 'PUT', {
    items: [{
      title: 'Книга для ' + player.name, note: 'На русском', url: 'https://example.com/book',
      ...(player.id === host.player.id ? { photo } : {}),
    }],
    avoid: 'Без свечей',
  })));
  assert.equal((await request(path + '/wishlist', host.token)).items[0].photo, photo);
  assert.equal((await request(path + '/wishlist', second.token)).items[0].photo, undefined);
  assert.equal(Object.hasOwn(await request(path + '?summary=1', host.token), 'wishlist'), false);
  await Promise.all([1, 2].map(() => request(path + '/draw', host.token, 'POST')));
  await request('/join', outsider.token, 'POST', { code }, 409);
  await request(path + '/gift', outsider.token, 'GET', undefined, 404);

  const gifts = await Promise.all(players.map(({ token }) => request(path + '/gift', token)));
  assert.equal(new Set(gifts.map(({ recipient }) => recipient.id)).size, 3);
  gifts.forEach((gift, index) => {
    assert.notEqual(gift.recipient.id, players[index].player.id);
    assert.equal(gift.wishlist.items[0].title, 'Книга для ' + gift.recipient.name);
    assert.equal(gift.wishlist.items[0].photo, gift.recipient.id === host.player.id ? photo : undefined);
    assert.deepEqual(Object.keys(gift).sort(), ['bought', 'hasSanta', 'received', 'recipient', 'santaBought', 'wishlist']);
    assert.equal(gift.santaBought, false);
  });
  const hostView = await request(path, host.token);
  assert.equal(hostView.host, true);
  assert.deepEqual(hostView.progress, {total: 3, bought: 0, received: 0});
  assert.equal(Object.hasOwn(hostView, 'gifts'), false);
  await request(path + '/outcome', second.token, 'PUT', { outcome: 'completed' }, 403);
  await request(path + '/outcome', second.token, 'PUT', { outcome: 'cancelled' }, 403);
  await request(path + '/outcome', outsider.token, 'PUT', { outcome: 'cancelled' }, 404);

  const recipient = players.find(({ player }) => player.id === gifts[0].recipient.id);
  const initialWishlistUpdated = (await request(path, host.token)).wishlistUpdatedAt;
  assert.ok(initialWishlistUpdated);
  await request(path + '/wishlist', recipient.token, 'PUT', {
    items: [{ title: 'Книга для ' + recipient.player.name, note: 'Обновлено', url: 'https://example.com/book' }],
    avoid: 'Без свечей',
  });
  const afterWishlistEdit = (await request(path, host.token)).wishlistUpdatedAt;
  assert.ok(afterWishlistEdit >= initialWishlistUpdated);

  await request(path + '/chat?side=giving', host.token, 'POST', { text: 'Подойдёт в мягкой обложке?' });
  const messages = await request(path + '/chat?side=receiving', recipient.token);
  assert.equal(messages[0].mine, false);
  assert.equal(messages[0].text, 'Подойдёт в мягкой обложке?');
  assert.deepEqual(Object.keys(messages[0]).sort(), ['id', 'mine', 'sentAt', 'text']);
  assert.deepEqual((await request(path, host.token)).chatHeads, { giving: 0, receiving: 0 });
  assert.deepEqual((await request(path, recipient.token)).chatHeads, { giving: 0, receiving: messages[0].id });
  const chatSync = path + '/chat?side=receiving&sync=1';
  const after = chatSync + '&after=' + messages[0].id;
  assert.deepEqual(await request(chatSync, recipient.token), { canSend: true, messages });
  assert.deepEqual(await request(after, recipient.token), { canSend: true, messages: [] });
  await request(chatSync + '&after=-1', recipient.token, 'GET', undefined, 400);
  await request(path + '/chat?side=receiving', recipient.token, 'POST', { text: 'Да!' });
  assert.equal((await request(path + '/chat?side=giving', host.token))[1].text, 'Да!');
  const delta = await request(after, recipient.token);
  assert.equal(delta.canSend, true);
  assert.deepEqual(delta.messages.map(({ mine, text }) => ({ mine, text })), [{ mine: true, text: 'Да!' }]);
  assert.equal((await request(path + '/chat?side=receiving', host.token)).length, 0);
  await request(path + '/chat?side=receiving', outsider.token, 'GET', undefined, 404);

  await Promise.all([1, 2].map(() => request(path + '/status', host.token, 'PUT', { status: 'bought' })));
  assert.equal((await request(path + '/gift', recipient.token)).santaBought, true);
  await request(path + '/status', recipient.token, 'PUT', { status: 'received' });
  assert.deepEqual((await request(path, host.token)).progress, {total: 3, bought: 1, received: 1});

  const finishProfile = await beginSaving('/profile', host.token, { ...host.player, wishlist: hostWishlist });
  const finishWishlist = await beginSaving(path + '/wishlist', nextSession.token, hostWishlist);
  await request('/profile', host.token, 'DELETE');
  const completedSaves = await Promise.all([finishProfile(), finishWishlist()]);
  assert.deepEqual(completedSaves.map(({ status }) => status), [401, 401]);
  await Promise.all(completedSaves.map((response) => response.json()));
  await request('/profile', host.token, 'GET', undefined, 401);
  assert.equal((await request(path + '/gift', recipient.token)).hasSanta, false);
  assert.deepEqual(await request(path + '/chat?side=receiving', recipient.token), []);
  assert.deepEqual(await request(after, recipient.token), { canSend: false, messages: [], counterpartDeleted: true });
  const santa = players[gifts.findIndex((gift) => gift.recipient.id === host.player.id)];
  const deletedGift = await request(path + '/gift', santa.token);
  assert.equal(deletedGift.recipient.name, 'Игрок удалён');
  assert.deepEqual(deletedGift.wishlist, {});

  await request(path + '/chat?side=giving', recipient.token, 'POST', { text: 'Можно уточнить размер?' });
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const chatNotices = database.prepare("SELECT player FROM notices WHERE id LIKE 'chat:%'").all();
    assert.deepEqual(chatNotices.map(({ player }) => player).sort(), [recipient.player.id, santa.player.id].sort());
  } finally {
    database.close();
  }

  // The organizer can close the exchange early with outstanding confirmations.
  await Promise.all([1, 2].map(() => request(path + '/outcome', second.token, 'PUT', { outcome: 'completed' })));
  assert.equal((await request(path, third.token)).outcome, 'completed');
  assert.equal((await request('/rooms', third.token)).find((room) => room.id === id).outcome, 'completed');
  await request(path + '/outcome', second.token, 'PUT', { outcome: 'cancelled' }, 409);
  await request(path + '/status', third.token, 'PUT', { status: 'received' }, 409);
  await request(path + '/wishlist', third.token, 'PUT', { items: [] }, 409);
  await request(path + '/chat?side=giving', third.token, 'POST', { text: 'Игра закрыта' }, 409);
  const archivedChat = await request(path + '/chat?side=giving&sync=1', recipient.token);
  assert.equal(archivedChat.canSend, false);
  assert.equal(archivedChat.outcome, 'completed');
  assert.equal(archivedChat.messages.at(-1).text, 'Можно уточнить размер?');
  assert.deepEqual(await request(after, recipient.token), {
    canSend: false, messages: [], outcome: 'completed', counterpartDeleted: true,
  });
  await request(path + '/gift', third.token);

  await request(path, third.token, 'DELETE', undefined, 403);
  await request(path, outsider.token, 'DELETE', undefined, 404);
  assert.equal((await request(path, second.token)).outcome, 'completed');
  await request(path, second.token, 'DELETE');
  await request(path, second.token, 'DELETE', undefined, 404);
  await request(path + '/gift', third.token, 'GET', undefined, 404);
  await request('/join', outsider.token, 'POST', { code }, 404);
  assert(!(await request('/rooms', third.token)).some((room) => room.id === id));
  assert.equal((await request('/profile', third.token)).id, third.player.id);

  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    for (const table of ['members', 'exclusions', 'gifts', 'messages', 'notices']) {
      assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE room = ?`).get(id).count, 0, table);
    }
    assert(db.prepare('SELECT 1 FROM rooms WHERE code = ?').get('SNOW26'));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }

  const cancelRoom = async (drawn) => {
    const { id: roomId } = await request('/rooms', second.token, 'POST', {
      title: 'Отмена игры', budget: 10000, currency: 'KZT', drawAt, giftAt,
    });
    const roomPath = '/rooms/' + roomId;
    const { code: invite } = await request(roomPath, second.token);
    if (drawn) {
      await Promise.all([third, outsider].map(({ token }) => request('/join', token, 'POST', { code: invite })));
      await request(roomPath + '/draw', second.token, 'POST');
      await Promise.all([second, third, outsider].map(({ token }) =>
        request(roomPath + '/status', token, 'PUT', { status: 'received' })));
      const room = await request(roomPath, second.token);
      assert.equal(room.progress.received, 3);
      assert.equal(room.outcome, null);
    }
    await request(roomPath + '/outcome', second.token, 'PUT', { outcome: 'cancelled' });
    assert.equal((await request(roomPath, second.token)).outcome, 'cancelled');
    await request(roomPath + '/draw', second.token, 'POST', undefined, 409);
    assert.equal((await request(roomPath + '/gift', second.token, 'GET', undefined, 409, 'en')).error, 'Game cancelled');
    if (!drawn) await request('/join', outsider.token, 'POST', { code: invite }, 409);
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
      assert.equal(db.prepare("SELECT COUNT(*) AS count FROM notices WHERE room = ? AND (id LIKE 'gift:%' OR id LIKE 'draw:%')").get(roomId).count, 0);
    } finally {
      db.close();
    }
    await request(roomPath, second.token, 'DELETE');
    await request(roomPath, second.token, 'GET', undefined, 404);
  };
  await cancelRoom(false);
  await cancelRoom(true);

  const active = await request('/rooms', second.token, 'POST', {
    title: 'Активная игра', budget: 10000, currency: 'KZT', drawAt, giftAt,
  });
  const activePath = '/rooms/' + active.id;
  const activeRoom = await request(activePath, second.token);
  await request('/join', third.token, 'POST', { code: activeRoom.code });
  await request(activePath + '/exclusions', second.token, 'PUT', { first: second.player.id, second: third.player.id });
  assert.equal((await request(activePath, second.token)).exclusions.length, 1);
  await request(activePath, second.token, 'DELETE');
  assert(!(await request('/rooms', second.token)).some((room) => room.id === active.id));
  const activeDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    assert.equal(activeDb.prepare('SELECT COUNT(*) AS count FROM exclusions WHERE room = ?').get(active.id).count, 0);
  } finally {
    activeDb.close();
  }
});

test('room creation is idempotent per host requestId and public config exposes only botUsername', async (t) => {
  const server = makeServer({ databasePath: ':memory:', demo: true, token: 'secret-token', botUsername: 'secret_claus_bot' });
  t.after(() => new Promise((resolve) => server.close(resolve)));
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
  assert.equal(config.botUsername, 'secret_claus_bot');
  assert.equal(Object.hasOwn(config, 'token'), false);

  const [firstHost, secondHost] = await Promise.all([0, 1].map((demo) => request('/session', null, 'POST', { demo })));
  const drawAt = new Date(Date.now() + 86400000).toISOString();
  const giftAt = new Date(Date.now() + 86400000 * 2).toISOString();
  const payload = {
    title: 'Повторное создание', budget: 15000, currency: 'KZT',
    drawAt, giftAt, drawDay: drawAt.slice(0, 10), giftDay: giftAt.slice(0, 10),
    requestId: 'create-retry-key-001',
  };

  await request('/rooms', firstHost.token, 'POST', { ...payload, requestId: 'bad key!' }, 400);
  const created = await request('/rooms', firstHost.token, 'POST', payload);
  const retried = await request('/rooms', firstHost.token, 'POST', payload);
  assert.equal(retried.id, created.id);

  const rooms = await request('/rooms', firstHost.token);
  assert.equal(rooms.filter((room) => room.id === created.id).length, 1);
  assert.equal(rooms.filter((room) => room.title === 'Повторное создание').length, 1);

  const otherHostRoom = await request('/rooms', secondHost.token, 'POST', payload);
  assert.notEqual(otherHostRoom.id, created.id);
});

test('organizer can reveal pairs after draw and recipients can thank their Santa with a gift photo', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'santa-reveal-test-'));
  const databasePath = join(directory, 'game.sqlite');
  const server = makeServer({ databasePath, demo: true, token: 'notification-test', botUsername: 'test_bot' });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';

  async function request(path, token, method = 'GET', body, status = 200, locale = 'ru') {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Santa-Language': locale, ...(token && { Authorization: 'Bearer ' + token }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }

  const [host, second, third, outsider] = await Promise.all([0, 1, 2, 3].map((demo) =>
    request('/session', null, 'POST', { demo })));
  const drawAt = new Date(Date.now() + 86400000).toISOString();
  const giftAt = new Date(Date.now() + 86400000 * 2).toISOString();
  const { id } = await request('/rooms', host.token, 'POST', {
    title: 'Вечер раскрытия', budget: 10000, currency: 'KZT', drawAt, giftAt,
  });
  const path = '/rooms/' + id;
  const { code } = await request(path, host.token);
  await Promise.all([second, third].map(({ token }) => request('/join', token, 'POST', { code })));

  // Before draw: reveal and thanks are blocked.
  await request(path + '/reveal', host.token, 'POST', undefined, 409);
  await request(path + '/reveal', host.token, 'GET', undefined, 409);
  await request(path + '/thanks', host.token, 'PUT', { text: 'Спасибо!' }, 409);

  await request(path + '/draw', host.token, 'POST');

  // After draw but before reveal: strict anonymity holds even for the organizer.
  assert.equal((await request(path, host.token)).revealed, false);
  await request(path + '/reveal', host.token, 'GET', undefined, 409);
  await request(path + '/reveal', second.token, 'GET', undefined, 409);
  await request(path + '/thanks', second.token, 'PUT', { text: 'Рано благодарить' }, 409);
  await request(path + '/reveal', second.token, 'POST', undefined, 403);
  await request(path + '/reveal', outsider.token, 'POST', undefined, 404);
  await request(path + '/reveal', outsider.token, 'GET', undefined, 404);

  const gifts = await Promise.all([host, second, third].map(({ token }) => request(path + '/gift', token)));

  // Organizer reveals pairs (idempotent under concurrent requests).
  const [firstReveal, secondReveal] = await Promise.all([1, 2].map(() => request(path + '/reveal', host.token, 'POST')));
  assert.equal(firstReveal.ok, true);
  assert.equal(firstReveal.revealedAt, secondReveal.revealedAt);

  const roomAfterReveal = await request(path, host.token);
  assert.equal(roomAfterReveal.revealed, true);
  assert.equal(Object.hasOwn(roomAfterReveal, 'pairs'), false);

  const players = [host, second, third];
  const hostSanta = players[gifts.findIndex((gift) => gift.recipient.id === host.player.id)];
  const hostReveal = await request(path + '/reveal', host.token);
  assert.equal(hostReveal.mySanta.id, hostSanta.player.id);
  assert.equal(hostReveal.canThank, true);
  assert.equal(hostReveal.myThanks, null);
  assert.equal(hostReveal.pairs.length, 3);
  for (let index = 0; index < players.length; index++) {
    const pair = hostReveal.pairs.find(({ giver }) => giver.id === players[index].player.id);
    assert.ok(pair);
    assert.equal(pair.recipient.id, gifts[index].recipient.id);
  }

  // Validation and saving a thank-you note with a gift photo.
  await request(path + '/thanks', host.token, 'PUT', { text: '   ' }, 400);
  await request(path + '/thanks', host.token, 'PUT', { text: 'Спасибо', photo: 'data:image/svg+xml;base64,PHN2Zz4=' }, 400);
  await request(path + '/thanks', host.token, 'PUT', { text: 'Огромное спасибо за подарок!', photo });

  const roomWithThanks = await request(path, second.token);
  assert.ok(roomWithThanks.thanksUpdatedAt);

  const santaReveal = await request(path + '/reveal', hostSanta.token);
  const myGiftPair = santaReveal.pairs.find(({ giver }) => giver.id === hostSanta.player.id);
  assert.equal(myGiftPair.thanks.text, 'Огромное спасибо за подарок!');
  assert.equal(myGiftPair.thanks.photo, photo);
  assert.equal((await request(path + '/reveal', host.token)).myThanks.text, 'Огромное спасибо за подарок!');

  // Verify reveal and thanks notifications were queued.
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const revealNotices = db.prepare("SELECT player FROM notices WHERE id LIKE 'reveal:%'").all();
    assert.deepEqual(revealNotices.map(({ player }) => player).sort(), players.map(({ player }) => player.id).sort());
    const thanksNotices = db.prepare("SELECT player FROM notices WHERE id LIKE 'thanks:%'").all();
    assert.deepEqual(thanksNotices.map(({ player }) => player), [hostSanta.player.id]);
  } finally {
    db.close();
  }

  // Deleting the recipient's account wipes their thank-you text and gift photo too.
  await request('/profile', host.token, 'DELETE');
  const afterDeleteReveal = await request(path + '/reveal', hostSanta.token);
  const deletedRecipientPair = afterDeleteReveal.pairs.find(({ giver }) => giver.id === hostSanta.player.id);
  assert.equal(deletedRecipientPair.recipient.deleted, true);
  assert.equal(deletedRecipientPair.thanks, null);

  // If Santa deleted their account, their recipient cannot send thanks.
  const hostRecipient = players.find(({ player }) => player.id === gifts[0].recipient.id);
  const recipientReveal = await request(path + '/reveal', hostRecipient.token);
  assert.equal(recipientReveal.mySanta.deleted, true);
  assert.equal(recipientReveal.canThank, false);
  await request(path + '/thanks', hostRecipient.token, 'PUT', { text: 'Спасибо!' }, 409);

  // Cancelled room refuses reveal.
  await request(path + '/outcome', second.token, 'PUT', { outcome: 'cancelled' });
  await request(path + '/reveal', second.token, 'GET', undefined, 409);
  await request(path + '/reveal', second.token, 'POST', undefined, 409);
});

test('organizer can edit open rooms, scheduled auto-draw runs at drawAt, and join endpoint enforces rate limits', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'santa-autodraw-test-'));
  const databasePath = join(directory, 'game.sqlite');
  const server = makeServer({
    databasePath, demo: true, token: 'notification-test', botUsername: 'test_bot',
    rateLimits: { join: 3, session: 30, chat: 40 },
  });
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
    return { result, headers: response.headers };
  }

  const [host, second, third] = await Promise.all([0, 1, 2].map(async (demo) => (await request('/session', null, 'POST', { demo })).result));
  const now = Date.now();
  const drawAt = new Date(now + 60000).toISOString();
  const giftAt = new Date(now + 86400000 * 3).toISOString();

  const { result: manualCreated } = await request('/rooms', host.token, 'POST', {
    title: 'Ручная игра', budget: 5000, currency: 'RUB', drawAt, giftAt, autoDraw: false,
  });
  const { result: autoCreated } = await request('/rooms', host.token, 'POST', {
    title: 'Автоигра', budget: 8000, currency: 'KZT', drawAt, giftAt, autoDraw: true,
  });
  const autoPath = '/rooms/' + autoCreated.id;
  const { result: autoRoom } = await request(autoPath, host.token);
  assert.equal(autoRoom.autoDraw, true);

  await request('/join', second.token, 'POST', { code: autoRoom.code });
  // Non-host cannot edit room details.
  await request(autoPath, second.token, 'PATCH', {
    title: 'Чужая правка', budget: 9000, currency: 'KZT', drawAt, giftAt, autoDraw: true,
  }, 403);
  // Host can edit room details before draw.
  await request(autoPath, host.token, 'PATCH', {
    title: 'Автоигра 2027', budget: 12000, currency: 'RUB',
    drawAt, giftAt, drawDay: drawAt.slice(0, 10), giftDay: giftAt.slice(0, 10), autoDraw: true,
  });
  const { result: editedRoom } = await request(autoPath, host.token);
  assert.equal(editedRoom.title, 'Автоигра 2027');
  assert.equal(editedRoom.budget, 12000);
  assert.equal(editedRoom.currency, 'RUB');

  // At drawAt with only 2 players: auto-draw records failure notice and waits for a fix.
  server.runScheduledDraws(now + 120000);
  assert.equal((await request(autoPath, host.token)).result.drawn, false);
  const dbBefore = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const failedNotices = dbBefore.prepare("SELECT player FROM notices WHERE id LIKE 'autodraw-failed:%'").all();
    assert.deepEqual(failedNotices.map(({ player }) => player), [host.player.id]);
  } finally {
    dbBefore.close();
  }

  // Joining a 3rd player resets autoDrawFailed so the next tick draws automatically.
  await request('/join', third.token, 'POST', { code: autoRoom.code });
  server.runScheduledDraws(now + 120000);
  assert.equal((await request(autoPath, host.token)).result.drawn, true);
  assert.equal((await request('/rooms/' + manualCreated.id, host.token)).result.drawn, false);
  const gifts = await Promise.all([host, second, third].map(async ({ token }) => (await request(autoPath + '/gift', token)).result));
  assert.equal(new Set(gifts.map(({ recipient }) => recipient.id)).size, 3);

  // Room cannot be edited once drawn.
  await request(autoPath, host.token, 'PATCH', {
    title: 'Поздно менять', budget: 12000, currency: 'RUB', drawAt, giftAt, autoDraw: true,
  }, 409);

  // Rate limit triggers 429 with Retry-After on excessive /api/join attempts.
  await request('/join', host.token, 'POST', { code: 'NOPE01' }, 404);
  await request('/join', host.token, 'POST', { code: 'NOPE02' }, 404);
  await request('/join', host.token, 'POST', { code: 'NOPE03' }, 404);
  const limited = await request('/join', host.token, 'POST', { code: 'NOPE04' }, 429);
  assert.ok(Number(limited.headers.get('Retry-After')) >= 1);
});

test('players can toggle Telegram notifications on and off in profile settings', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'santa-notify-test-'));
  const databasePath = join(directory, 'game.sqlite');
  const server = makeServer({ databasePath, demo: true, token: 'notification-test', botUsername: 'test_bot' });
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

  const [host, second, third] = await Promise.all([0, 1, 2].map((demo) => request('/session', null, 'POST', { demo })));
  assert.equal((await request('/profile?summary=1', host.token)).notificationsEnabled, true);

  await request('/profile/notifications', second.token, 'PUT', { enabled: 'no' }, 400);
  await request('/profile/notifications', second.token, 'PUT', { enabled: false });
  assert.equal((await request('/profile?summary=1', second.token)).notificationsEnabled, false);

  const drawAt = new Date(Date.now() + 86400000).toISOString();
  const giftAt = new Date(Date.now() + 86400000 * 2).toISOString();
  const { id } = await request('/rooms', host.token, 'POST', {
    title: 'Проверка уведомлений', budget: 10000, currency: 'KZT', drawAt, giftAt,
  });
  const path = '/rooms/' + id;
  const { code } = await request(path, host.token);
  await Promise.all([second, third].map(({ token }) => request('/join', token, 'POST', { code })));
  await request(path + '/draw', host.token, 'POST');

  const gifts = await Promise.all([host, second, third].map(({ token }) => request(path + '/gift', token)));
  const santaOfSecond = [host, second, third][gifts.findIndex((gift) => gift.recipient.id === second.player.id)];
  await request(path + '/chat?side=giving', santaOfSecond.token, 'POST', { text: 'Тихое сообщение' });

  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    assert.deepEqual(db.prepare('SELECT id FROM notices WHERE player = ?').all(second.player.id), []);
    assert.ok(db.prepare('SELECT id FROM notices WHERE player = ?').all(host.player.id).length > 0);
  } finally {
    db.close();
  }

  await request('/profile/notifications', second.token, 'PUT', { enabled: true });
  assert.equal((await request('/profile?summary=1', second.token)).notificationsEnabled, true);
  await request(path + '/chat?side=giving', santaOfSecond.token, 'POST', { text: 'Теперь со звуком' });

  const dbAfter = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const notices = dbAfter.prepare('SELECT id FROM notices WHERE player = ?').all(second.player.id).map(({ id }) => id);
    assert.ok(notices.some((noticeId) => noticeId.startsWith('chat:')));
  } finally {
    dbAfter.close();
  }

  // Disabling notifications immediately suppresses already-due pending notices so re-enabling does not fire stale alerts.
  await request('/profile/notifications', second.token, 'PUT', { enabled: false });
  const dbMuted = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const pending = dbMuted.prepare('SELECT id FROM notices WHERE player = ? AND done = 0 AND due <= ?')
      .all(second.player.id, Date.now());
    assert.deepEqual(pending, []);
  } finally {
    dbMuted.close();
  }
});

test('audit regressions: live santaBought, chat otherHead, deleted-counterpart status, and proxy rate-limit IP', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'santa-audit-test-'));
  const databasePath = join(directory, 'game.sqlite');
  const server = makeServer({ databasePath, demo: true, rateLimits: { join: 10, session: 4, chat: 10 } });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';

  async function request(path, token, method = 'GET', body, status = 200, extraHeaders = {}) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }

  // Rightmost X-Forwarded-For IP cannot be bypassed by spoofing leftmost entries.
  const [host, second, third] = await Promise.all([0, 1, 2].map((demo) => request('/session', null, 'POST', { demo })));
  await request('/session', null, 'POST', { demo: 0 }, 200, { 'X-Forwarded-For': '10.0.0.1, 203.0.113.9' });
  await request('/session', null, 'POST', { demo: 0 }, 200, { 'X-Forwarded-For': '10.0.0.2, 203.0.113.9' });
  await request('/session', null, 'POST', { demo: 0 }, 200, { 'X-Forwarded-For': '10.0.0.3, 203.0.113.9' });
  await request('/session', null, 'POST', { demo: 0 }, 200, { 'X-Forwarded-For': '10.0.0.4, 203.0.113.9' });
  await request('/session', null, 'POST', { demo: 0 }, 429, { 'X-Forwarded-For': '10.0.0.5, 203.0.113.9' });

  const drawAt = new Date(Date.now() + 86400000).toISOString();
  const giftAt = new Date(Date.now() + 86400000 * 2).toISOString();
  const { id } = await request('/rooms', host.token, 'POST', {
    title: 'Проверка багов', budget: 5000, currency: 'KZT', drawAt, giftAt,
  });
  const path = '/rooms/' + id;
  const { code } = await request(path, host.token);
  await Promise.all([second, third].map(({ token }) => request('/join', token, 'POST', { code })));
  await request(path + '/draw', host.token, 'POST');

  const players = [host, second, third];
  const gifts = await Promise.all(players.map(({ token }) => request(path + '/gift', token)));
  const santaOfSecond = players[gifts.findIndex((gift) => gift.recipient.id === second.player.id)];
  const recipientOfSecond = players.find(({ player }) => player.id === gifts[1].recipient.id);

  // Room summary exposes santaBought so non-host polling refreshes the opened envelope live.
  assert.equal((await request(path + '?summary=1', second.token)).santaBought, false);
  await request(path + '/status', santaOfSecond.token, 'PUT', { status: 'bought' });
  assert.equal((await request(path + '?summary=1', second.token)).santaBought, true);

  // Chat sync exposes otherHead so the unread badge on the opposite chat tab updates while in chat.
  await request(path + '/chat?side=giving', santaOfSecond.token, 'POST', { text: 'Привет от Санты' });
  const givingSync = await request(path + '/chat?side=giving&sync=1&after=0', second.token);
  assert.ok(Number.isSafeInteger(givingSync.otherHead) && givingSync.otherHead > 0);
  const receivingSync = await request(path + '/chat?side=receiving&sync=1&after=0', second.token);
  assert.equal(receivingSync.otherHead ?? 0, 0);

  // Marking bought or received is rejected with 409 when the counterpart deleted their account.
  await request('/profile', recipientOfSecond.token, 'DELETE');
  await request(path + '/status', second.token, 'PUT', { status: 'bought' }, 409);
  await request('/profile', santaOfSecond.token, 'DELETE');
  await request(path + '/status', second.token, 'PUT', { status: 'received' }, 409);
});
