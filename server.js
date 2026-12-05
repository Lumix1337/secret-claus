import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { drawNames } from './draw.js';
import { demoPlayers, openStore } from './store.js';
import { botRequest, safeEqual, verifyTelegram } from './telegram.js';
import { JPEG_PREFIX, MAX_PHOTO_CHARS } from './shared/wishlist-limits.ts';
import { normalizeLanguage, translate } from './shared/i18n.ts';
import { characterChoices } from './shared/character-choices.ts';
import { staticAssets } from './static-assets.js';

const DAY = 86400000;
const WISHLIST_LIMIT = 32768 + 12 * MAX_PHOTO_CHARS;
const frontend = new URL('./dist/', import.meta.url);
const serveAsset = staticAssets(frontend);

function demand(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

function field(value, max) {
  return typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, max) : '';
}

function calendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function displayPlayer(player) {
  return { id: player.id, name: player.name, avatar: JSON.parse(player.avatar), deleted: Boolean(player.deleted) };
}

function cleanWishlist(body) {
  const items = Array.isArray(body?.items) ? body.items.slice(0, 12).map((item) => {
    const title = field(item?.title, 100);
    const note = field(item?.note, 350);
    const url = field(item?.url, 1200);
    const photo = item?.photo ?? '';
    demand(!url || /^https?:\/\/[^\s]+$/i.test(url), 400, 'Ссылка должна начинаться с https:// или http://.');
    demand(title || (!note && !url && !photo), 400, 'Добавьте название к каждому желанию.');
    if (photo !== '') {
      const valid = typeof photo === 'string' && photo.length <= MAX_PHOTO_CHARS && photo.startsWith(JPEG_PREFIX);
      const encoded = valid ? photo.slice(JPEG_PREFIX.length) : '';
      const bytes = Buffer.from(encoded, 'base64');
      demand(bytes.length >= 5 && bytes.toString('base64') === encoded &&
        bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9,
      400, 'Загрузите фото через поле карточки желания.');
    }
    return photo ? { title, note, url, photo } : { title, note, url };
  }).filter((item) => item.title) : [];
  return { items, avoid: field(body?.avoid, 350) };
}

async function readJson(request, limit = 32768) {
  demand(Number(request.headers['content-length'] ?? 0) <= limit, 413, 'Данные слишком большие.');
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    demand(length <= limit, 413, 'Данные слишком большие.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // The client gets the same message for malformed JSON and non-object bodies.
  }
  demand(false, 400, 'Не удалось прочитать данные.');
}

export function makeServer({ databasePath = ':memory:', databaseUrl, databaseCaFile, demo = false, token, botUsername, webhookSecret, publicUrl } = {}) {
  const store = openStore({ path: databasePath, databaseUrl, caFile: databaseCaFile, demo });
  const { get, all, run, transaction, queue, position } = store;
  const inviteLink = (code) => token ? 'https://t.me/' + botUsername + '?start=i_' + code : '/?invite=' + code;
  function miniAppButton(text, parameters = {}) {
    const url = new URL(publicUrl);
    for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
    return { inline_keyboard: [[{ text, web_app: { url: url.href } }]] };
  }

  async function roomFor(id, me) {
    const room = await get('SELECT rooms.* FROM rooms JOIN members ON rooms.id = members.room WHERE rooms.id = ? AND members.player = ?', id, me.id);
    demand(room, 404, 'Игра не найдена.');
    return room;
  }

  function demandOpen(room) {
    demand(!room.outcome, 409, 'Игра уже закрыта.');
  }

  async function roomView(room, me, includeWishlist) {
    const roster = await all(`SELECT players.id, players.name, players.avatar, players.deleted, members.wishlist IS NOT NULL AS ready
      FROM members JOIN players ON players.id = members.player
      WHERE members.room = ? ORDER BY members.${position}`, room.id);
    const host = room.host === me.id;
    const { id, code, title, budget, currency, drawAt, giftAt, drawDay, giftDay, drawn, outcome } = room;
    return {
      id, title, budget, currency, drawAt, giftAt, drawDay, giftDay, drawn: Boolean(drawn), outcome, host, hostId: room.host,
      code, invite: inviteLink(code),
      participants: roster.map((player) => ({ ...displayPlayer(player), ready: Boolean(player.ready) })),
      exclusions: host ? await all('SELECT first, second FROM exclusions WHERE room = ? ORDER BY first, second', id) : [],
      progress: host && drawn ? await get('SELECT COUNT(*) AS total, SUM(bought) AS bought, SUM(received) AS received FROM gifts WHERE room = ?', id) : null,
      ...(includeWishlist ? { wishlist: await ownWishlist(id, me) } : {}),
    };
  }

  async function ownWishlist(id, me) {
    const { wishlist } = await get(`SELECT COALESCE(members.wishlist, players.defaults) AS wishlist
      FROM members JOIN players ON players.id = members.player WHERE members.room = ? AND members.player = ?`, id, me.id);
    return JSON.parse(wishlist);
  }

  async function giftFor(room, me, side) {
    const gift = side === 'giving'
      ? await get('SELECT * FROM gifts WHERE room = ? AND giver = ?', room.id, me.id)
      : await get('SELECT * FROM gifts WHERE room = ? AND recipient = ?', room.id, me.id);
    demand(gift, 409, 'Жеребьёвка ещё не прошла.');
    return gift;
  }

  async function createSession(request) {
    const body = await readJson(request);
    return transaction(async () => {
      let me;
      let initialLocale;
      if (demo && Number.isInteger(body.demo) && demoPlayers[body.demo]) {
        const sample = demoPlayers[body.demo];
        me = await store.player('demo:' + body.demo, null, sample.name, sample.avatar);
      } else if (token) {
        const user = verifyTelegram(body.initData, token);
        demand(user, 401, 'Откройте игру внутри Telegram, чтобы войти.');
        me = await store.player('tg:' + user.id, String(user.id), field(user.first_name, 40) || 'Санта', demoPlayers[0].avatar);
        initialLocale = normalizeLanguage(user.language_code);
      }
      demand(me, 401, 'Выберите профиль для входа.');
      const locale = body.locale ? normalizeLanguage(body.locale) : me.locale ?? initialLocale;
      if (locale && locale !== me.locale) await run('UPDATE players SET locale = ? WHERE id = ?', locale, me.id);
      return { token: await store.session(me.id), player: displayPlayer(me) };
    });
  }

  async function profileApi(request, path, me, { write, writeJson }) {
    const { method } = request;
    if (path === '/api/profile/language' && method === 'PUT') return writeJson(async ({ locale }) => {
      demand(['ru', 'kk', 'en'].includes(locale), 400, 'Выберите поддерживаемый язык.');
      await run('UPDATE players SET locale = ? WHERE id = ?', locale, me.id);
      return { ok: true };
    });
    if (path === '/api/profile/wishlist' && method === 'PUT') return writeJson(async (body) => {
      await run('UPDATE players SET defaults = ? WHERE id = ?', JSON.stringify(cleanWishlist(body)), me.id);
      return { ok: true };
    }, WISHLIST_LIMIT);
    if (path === '/api/profile') {
      if (method === 'GET') {
        const profile = { ...displayPlayer(me), locale: me.locale };
        if (new URL(request.url, 'http://local').searchParams.get('summary') === '1') return profile;
        return { ...profile, wishlist: JSON.parse((await get('SELECT defaults FROM players WHERE id = ?', me.id)).defaults) };
      }
      if (method === 'PUT' || method === 'PATCH') return writeJson(async (body) => {
        const name = field(body.name, 40);
        const { hero, color, accessory } = body.avatar ?? {};
        const validAvatar = Object.entries({ hero, color, accessory }).every(([group, value]) =>
          typeof value === 'string' && Object.hasOwn(characterChoices[group], value));
        demand(name && validAvatar, 400, 'Укажите имя и настройки персонажа.');
        const avatar = JSON.stringify({ hero, color, accessory });
        if (method === 'PATCH') await run('UPDATE players SET name = ?, avatar = ? WHERE id = ?', name, avatar, me.id);
        else await run('UPDATE players SET name = ?, avatar = ?, defaults = ? WHERE id = ?', name, avatar,
          JSON.stringify(cleanWishlist(body.wishlist)), me.id);
        return { ok: true };
      }, method === 'PUT' ? WISHLIST_LIMIT : undefined);
      if (method === 'DELETE') return write(async () => {
        await run('DELETE FROM sessions WHERE player = ?', me.id);
        await run('DELETE FROM notices WHERE player = ?', me.id);
        await run(`DELETE FROM messages WHERE EXISTS (
          SELECT 1 FROM gifts WHERE gifts.room = messages.room AND gifts.giver = messages.giver
          AND (gifts.giver = ? OR gifts.recipient = ?))`, me.id, me.id);
        await run('DELETE FROM members WHERE player = ? AND room IN (SELECT id FROM rooms WHERE drawn = 0 AND outcome IS NULL)', me.id);
        await run('UPDATE members SET wishlist = NULL WHERE player = ?', me.id);
        await run(`UPDATE rooms SET host = COALESCE((
          SELECT members.player FROM members JOIN players ON players.id = members.player
          WHERE members.room = rooms.id AND players.deleted = 0 AND players.id != ?
          ORDER BY members.${position} LIMIT 1), host) WHERE host = ?`, me.id, me.id);
        await run("UPDATE players SET name = 'Игрок удалён', avatar = ?, defaults = '{}', telegram = NULL, identity = NULL, locale = NULL, deleted = 1 WHERE id = ?",
          JSON.stringify({ hero: 'bear', color: 'lavender', accessory: 'none' }), me.id);
        return { ok: true };
      });
    }
    demand(false, 404, 'Страница не найдена.');
  }

  async function roomChat(request, id, me, writeJson) {
    const { method } = request;
    const room = await roomFor(id, me);
    const params = new URL(request.url, 'http://local').searchParams;
    const side = params.get('side');
    demand(['giving', 'receiving'].includes(side), 400, 'Выберите диалог.');
    const gift = await giftFor(room, me, side);
    const other = side === 'giving' ? gift.recipient : gift.giver;
    if (method === 'GET') {
      const sync = params.get('sync') === '1';
      const after = sync ? Number(params.get('after') ?? 0) : 0;
      demand(Number.isSafeInteger(after) && after >= 0, 400, 'Выберите диалог.');
      const counterpartDeleted = sync && (await get('SELECT deleted FROM players WHERE id = ?', other)).deleted;
      const canSend = !room.outcome && !counterpartDeleted;
      const messages = counterpartDeleted ? [] : (await all(`SELECT id, side, text, "sentAt" FROM messages
        WHERE room = ? AND giver = ? AND id > ? ORDER BY id DESC LIMIT 100`, id, gift.giver, after))
        .reverse().map((message) => ({ id: message.id, mine: message.side === side, text: message.text, sentAt: message.sentAt }));
      if (!sync) return messages;
      return { canSend, messages,
        ...(room.outcome ? { outcome: room.outcome } : {}),
        ...(counterpartDeleted ? { counterpartDeleted: true } : {}),
      };
    }
    return writeJson(async (body) => {
      demandOpen(await roomFor(id, me));
      const text = field(body.text, 1500);
      demand(text, 400, 'Введите сообщение.');
      demand(!(await get('SELECT deleted FROM players WHERE id = ?', other)).deleted, 409, 'Участник удалил свой профиль.');
      await run('INSERT INTO messages(room, giver, side, text, "sentAt") VALUES(?,?,?,?,?)',
        id, gift.giver, side, text, new Date().toISOString());
      if (token) await queue('chat:' + randomUUID(), id, other, 'У вас новое сообщение в Тайном Санте.');
      return { ok: true };
    });
  }

  async function roomApi(request, id, action, me, { write, writeJson }) {
    const { method } = request;
    if (!action && method === 'GET') {
      const summary = new URL(request.url, 'http://local').searchParams.get('summary') === '1';
      return await roomView(await roomFor(id, me), me, !summary);
    }
    if (action === 'outcome' && method === 'PUT') return writeJson(async ({ outcome }) => {
      const room = await roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      demand(['completed', 'cancelled'].includes(outcome), 400, 'Выберите итог игры.');
      if (room.outcome === outcome) return { ok: true };
      demandOpen(room);
      demand(outcome !== 'completed' || room.drawn, 409, 'Сначала проведите жеребьёвку.');
      await run('UPDATE rooms SET outcome = ? WHERE id = ?', outcome, id);
      await run("DELETE FROM notices WHERE room = ? AND done = 0 AND (id LIKE 'gift:%' OR id LIKE 'draw:%')", id);
      return { ok: true };
    });
    if (action === 'wishlist' && method === 'GET') {
      await roomFor(id, me);
      return ownWishlist(id, me);
    }
    if (action === 'wishlist' && method === 'PUT') return writeJson(async (body) => {
      demandOpen(await roomFor(id, me));
      const wishlist = cleanWishlist(body);
      await run('UPDATE members SET wishlist = ? WHERE room = ? AND player = ?', JSON.stringify(wishlist), id, me.id);
      return { ok: true };
    }, WISHLIST_LIMIT);
    if (action === 'exclusions' && ['PUT', 'DELETE'].includes(method)) return writeJson(async ({ first, second }) => {
      const room = await roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      demandOpen(room);
      demand(!room.drawn, 409, 'Жеребьёвка уже прошла.');
      demand(typeof first === 'string' && typeof second === 'string' && first !== second, 400, 'Выберите двух разных игроков.');
      const [one, another] = [first, second].sort();
      demand((await get('SELECT COUNT(*) AS count FROM members WHERE room = ? AND player IN (?,?)', id, one, another)).count === 2,
        400, 'Оба игрока должны быть в комнате.');
      if (method === 'DELETE') await run('DELETE FROM exclusions WHERE room = ? AND first = ? AND second = ?', id, one, another);
      else await run('INSERT INTO exclusions(room, first, second) VALUES(?,?,?) ON CONFLICT(room, first, second) DO NOTHING', id, one, another);
      return { ok: true };
    });
    if (action === 'draw' && method === 'POST') return write(async () => {
      const room = await roomFor(id, me);
      demand(room.host === me.id, 403, 'Жеребьёвку запускает организатор.');
      demandOpen(room);
      if (room.drawn) return { ok: true };
      const players = (await all('SELECT player FROM members WHERE room = ?', id)).map(({ player }) => player);
      demand(players.length >= 3, 409, 'Для жеребьёвки нужны хотя бы три игрока.');
      const exclusions = (await all('SELECT first, second FROM exclusions WHERE room = ?', id)).map(({ first, second }) => [first, second]);
      const pairs = drawNames(players, exclusions);
      demand(pairs, 409, 'С этими исключениями распределить подарки не получается. Измените исключения или пригласите ещё игрока.');
      for (const [giver, recipient] of pairs) {
        await run('INSERT INTO gifts(room, giver, recipient) VALUES(?,?,?)', id, giver, recipient);
        if (token) {
          await queue('draw:' + id + ':' + giver, id, giver, 'Жеребьёвка прошла. Откройте свой конверт!');
          await queue('gift:' + id + ':' + giver, id, giver, 'Приближается вручение подарков!', Math.max(Date.now(), +new Date(room.giftAt) - DAY));
        }
      }
      await run('UPDATE rooms SET drawn = 1 WHERE id = ?', id);
      return { ok: true };
    });
    if (action === 'gift' && method === 'GET') {
      const room = await roomFor(id, me);
      demand(room.outcome !== 'cancelled', 409, 'Игра отменена');
      const outgoing = await giftFor(room, me, 'giving');
      const incoming = await giftFor(room, me, 'receiving');
      const recipient = await get('SELECT * FROM players WHERE id = ?', outgoing.recipient);
      const { wishlist } = await get('SELECT wishlist FROM members WHERE room = ? AND player = ?', id, recipient.id);
      const giver = await get('SELECT deleted FROM players WHERE id = ?', incoming.giver);
      return { recipient: displayPlayer(recipient), wishlist: JSON.parse(wishlist ?? '{}'),
        bought: Boolean(outgoing.bought), received: Boolean(incoming.received), hasSanta: !giver.deleted };
    }
    if (action === 'status' && method === 'PUT') return writeJson(async ({ status }) => {
      const room = await roomFor(id, me);
      demandOpen(room);
      demand(['bought', 'received'].includes(status), 400, 'Выберите статус подарка.');
      await giftFor(room, me, status === 'bought' ? 'giving' : 'receiving');
      if (status === 'bought') await run('UPDATE gifts SET bought = 1 WHERE room = ? AND giver = ?', room.id, me.id);
      else await run('UPDATE gifts SET received = 1 WHERE room = ? AND recipient = ?', room.id, me.id);
      return { ok: true };
    });
    if (action === 'chat' && ['GET', 'POST'].includes(method)) {
      return roomChat(request, id, me, writeJson);
    }
    demand(false, 404, 'Страница не найдена.');
  }

  async function api(request, path) {
    const { method } = request;
    if (method === 'GET' && path === '/api/config') {
      return { demo, telegram: Boolean(token), demoPlayers: demo ? demoPlayers : [] };
    }
    if (method === 'POST' && path === '/api/session') return createSession(request);

    const auth = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    const me = auth && await store.authenticate(auth);
    demand(me, 401, 'Войдите в игру ещё раз.');

    function write(action) {
      return transaction(async () => {
        demand(await store.authenticate(auth), 401, 'Войдите в игру ещё раз.');
        return action();
      });
    }

    async function writeJson(action, limit) {
      const body = await readJson(request, limit);
      return write(() => action(body));
    }

    if (path === '/api/profile' || path.startsWith('/api/profile/')) {
      return profileApi(request, path, me, { write, writeJson });
    }
    if (path === '/api/rooms' && method === 'GET') return all(`SELECT rooms.id, title, budget, currency, "drawAt", "giftAt",
      drawn, outcome, CASE WHEN host = ? THEN 1 ELSE 0 END AS host,
      (SELECT COUNT(*) FROM members WHERE room = rooms.id) AS count
      FROM rooms JOIN members ON members.room = rooms.id WHERE members.player = ? ORDER BY rooms.${position} DESC`, me.id, me.id);

    if (path === '/api/rooms' && method === 'POST') return writeJson(async (body) => {
      const title = field(body.title, 70);
      const { budget, currency, drawDay, giftDay } = body;
      const drawAt = new Date(body.drawAt);
      const giftAt = new Date(body.giftAt);
      demand(title && Number.isInteger(budget) && budget >= 1 && budget <= 10000000 && ['KZT', 'RUB', 'USD', 'EUR'].includes(currency),
        400, 'Укажите название, бюджет и валюту.');
      demand(Number.isFinite(+drawAt) && Number.isFinite(+giftAt) && +giftAt > Date.now() && +giftAt >= +drawAt && +giftAt < Date.now() + 730 * DAY,
        400, 'Выберите будущую дату вручения, начиная с даты жеребьёвки.');
      demand((drawDay === undefined && giftDay === undefined) || (calendarDay(drawDay) && calendarDay(giftDay) && giftDay >= drawDay),
        400, 'Выберите будущую дату вручения, начиная с даты жеребьёвки.');
      const id = await store.createRoom(me.id, {
        title, budget, currency, drawAt: drawAt.toISOString(), giftAt: giftAt.toISOString(), drawDay, giftDay,
      });
      return { id };
    });

    if (method === 'POST' && path === '/api/join') return writeJson(async ({ code }) => {
      const room = await get('SELECT * FROM rooms WHERE code = ? AND EXISTS (SELECT 1 FROM members WHERE room = rooms.id)',
        field(code, 30).toUpperCase());
      demand(room, 404, 'Приглашение не найдено. Проверьте код.');
      if (!await get('SELECT 1 FROM members WHERE room = ? AND player = ?', room.id, me.id)) {
        demandOpen(room);
        demand(!room.drawn, 409, 'Жеребьёвка уже прошла. Состав игры закрыт.');
        demand((await get('SELECT COUNT(*) AS count FROM members WHERE room = ?', room.id)).count < 60, 409, 'В комнате уже 60 участников.');
        await run('INSERT INTO members(room, player, wishlist) VALUES(?,?,NULL)', room.id, me.id);
      }
      return { id: room.id };
    });

    const match = path.match(/^\/api\/rooms\/([a-f0-9-]+)(?:\/(wishlist|exclusions|draw|gift|chat|status|outcome))?$/);
    if (match) {
      const [, id, action] = match;
      return roomApi(request, id, action, me, { write, writeJson });
    }
    demand(false, 404, 'Страница не найдена.');
  }

  let delivering = false;
  async function processNotices() {
    if (delivering) return;
    delivering = true;
    try {
      const pending = await all(`SELECT notices.*, players.telegram, players.locale FROM notices JOIN players ON players.id = notices.player
        WHERE notices.done = 0 AND notices.due <= ? AND players.telegram IS NOT NULL ORDER BY notices.due LIMIT 10`, Date.now());
      for (const notice of pending) {
        if (!await get('SELECT 1 FROM notices WHERE id = ? AND done = 0', notice.id)) continue;
        try {
          await botRequest(token, 'sendMessage', { chat_id: notice.telegram, text: translate(notice.locale, notice.text),
            reply_markup: miniAppButton(translate(notice.locale, 'Открыть игру'), { room: notice.room }) });
          await run('UPDATE notices SET done = 1 WHERE id = ?', notice.id);
        } catch (error) {
          const delay = Math.max(error.retryAfter ?? 0, error.permanent ? 3600 : 60 * 2 ** notice.attempts);
          await run('UPDATE notices SET attempts = attempts + 1, done = ?, due = ? WHERE id = ?',
            Number(notice.attempts >= 3), Date.now() + delay * 1000, notice.id);
        }
      }
    } finally {
      delivering = false;
    }
  }

  const server = createServer(async (request, response) => {
    // Leave the body buffered until asynchronous authorization has completed.
    request.pause();
    try {
      const { pathname } = new URL(request.url, 'http://local');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self'; img-src 'self' data: blob:; base-uri 'none'; object-src 'none'; form-action 'self'");
      const staticResponse = serveAsset(pathname, request, response);
      if (staticResponse && await staticResponse) return;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      await store.ready;
      if (pathname === '/telegram/webhook' && request.method === 'POST' && token && webhookSecret) {
        demand(safeEqual(request.headers['x-telegram-bot-api-secret-token'] ?? '', webhookSecret), 403, 'Недоступно.');
        const { message } = await readJson(request);
        const start = message?.text?.match(/^\/start(?:\s+(\S+))?\s*$/);
        if (message?.chat?.type === 'private' && start) {
          const invite = start[1]?.match(/^i_([A-Za-z0-9]{1,30})$/)?.[1];
          const text = invite ? 'Вас пригласили сыграть в Тайного Санту.' : 'Откройте Тайного Санту, чтобы создать игру или вступить по коду.';
          const player = await get('SELECT locale FROM players WHERE identity = ?', 'tg:' + message.chat.id);
          const locale = player?.locale ?? message.from?.language_code;
          await botRequest(token, 'sendMessage', { chat_id: message.chat.id, text: translate(locale, text),
            reply_markup: miniAppButton(translate(locale, invite ? 'Открыть приглашение' : 'Открыть Тайного Санту'), invite ? { invite } : {}) });
        }
        if (message?.chat?.type === 'private' && (message.write_access_allowed || start)) {
          await run('UPDATE notices SET due = ? WHERE player IN (SELECT id FROM players WHERE telegram = ?) AND attempts > 0 AND done = 0',
            Date.now(), String(message.chat.id));
        }
        response.end('{"ok":true}');
        return;
      }
      demand(pathname.startsWith('/api/'), 404, 'Страница не найдена.');
      response.end(JSON.stringify(await api(request, pathname)));
    } catch (error) {
      if (!error.status) console.error(error.name, 'while processing request');
      response.statusCode = error.status ?? 500;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({ error: translate(request.headers['x-santa-language'],
        error.status ? error.message : 'Сервер не смог выполнить запрос. Попробуйте ещё раз.') }));
    }
  });
  const timer = token && setInterval(() => processNotices().catch(() => console.error('Failed to process Telegram notifications')), 12000);
  server.on('close', () => {
    clearInterval(timer);
    void store.close().catch(() => console.error('Failed to close the database'));
  });
  return Object.assign(server, { databaseReady: store.ready });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { HOST = '127.0.0.1', PORT = '3000', TELEGRAM_BOT_TOKEN: token, TELEGRAM_BOT_USERNAME: botUsername,
    TELEGRAM_WEBHOOK_SECRET: webhookSecret, PUBLIC_URL: publicUrl, DEMO_MODE, DATABASE_PATH, DATABASE_URL, DATABASE_CA_FILE } = process.env;
  const demo = DEMO_MODE === '1' || process.argv.includes('--demo');
  if (demo && (HOST !== '127.0.0.1' || token)) throw new Error('Демо-режим предназначен для локального запуска без токена.');
  if (!demo && (!token || !/^[a-zA-Z0-9_]+$/.test(botUsername ?? '') || !/^[a-zA-Z0-9_-]{16,256}$/.test(webhookSecret ?? ''))) {
    throw new Error('Укажите токен, username бота без @ и webhook secret длиной от 16 символов.');
  }
  if (!demo && URL.parse(publicUrl ?? '')?.protocol !== 'https:') throw new Error('Укажите PUBLIC_URL с HTTPS.');
  if (!demo && !existsSync(new URL('index.html', frontend))) throw new Error('Соберите интерфейс командой npm run build.');
  const server = makeServer({
    databasePath: DATABASE_PATH || (demo ? './data/demo.sqlite' : './data/game.sqlite'),
    databaseUrl: demo ? undefined : DATABASE_URL, databaseCaFile: DATABASE_CA_FILE,
    demo, token, botUsername, webhookSecret, publicUrl,
  });
  try {
    await server.databaseReady;
    server.listen(Number(PORT), HOST, () => console.log('Тайный Санта: http://' + HOST + ':' + PORT + (demo ? ' (локальное демо)' : '')));
  } catch (error) {
    console.error('Database startup failed:', error.code ?? error.name);
    server.close();
    process.exitCode = 1;
  }
}
