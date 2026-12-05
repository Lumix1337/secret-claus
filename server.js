import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { exchangeGoogleCode, hashPassword, normalizeEmail, verifyPassword } from './auth.js';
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
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function calendarDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function displayPlayer(player) {
  return { id: player.id, name: player.name, avatar: JSON.parse(player.avatar), deleted: Boolean(player.deleted) };
}

function notificationsEnabled(raw) {
  if (typeof raw !== 'string' || !raw) return true;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.enabled === 'boolean') return parsed.enabled;
    return parsed?.draw !== false || parsed?.chat !== false || parsed?.gift !== false;
  } catch {
    return true;
  }
}

function validatePhoto(photo, message) {
  if (photo === undefined || photo === null || photo === '') return '';
  const valid = typeof photo === 'string' && photo.length <= MAX_PHOTO_CHARS && photo.startsWith(JPEG_PREFIX);
  const encoded = valid ? photo.slice(JPEG_PREFIX.length) : '';
  const bytes = Buffer.from(encoded, 'base64');
  demand(bytes.length >= 5 && bytes.toString('base64') === encoded &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9,
  400, message);
  return photo;
}

function cleanWishlist(body) {
  const items = Array.isArray(body?.items) ? body.items.slice(0, 12).map((item) => {
    const title = field(item?.title, 100);
    const note = field(item?.note, 350);
    const url = field(item?.url, 1200);
    const photo = item?.photo ?? '';
    demand(!url || (/^https?:\/\/[^\s]+$/i.test(url) && URL.canParse(url)), 400, 'Укажите корректную ссылку с https:// или http://.');
    demand(title || (!note && !url && !photo), 400, 'Добавьте название к каждому желанию.');
    const checkedPhoto = validatePhoto(photo, 'Загрузите фото через поле карточки желания.');
    return checkedPhoto ? { title, note, url, photo: checkedPhoto } : { title, note, url };
  }).filter((item) => item.title) : [];
  return { items, avoid: field(body?.avoid, 350) };
}

async function readJson(request, limit = 32768) {
  demand(Number(request.headers['content-length'] ?? 0) <= limit, 413, 'Данные слишком большие.');
  const chunks = [];
  let length = 0;
  // Keep the socket open long enough to send a 413 when a streamed body exceeds the limit.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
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

export function makeServer({
  databasePath = ':memory:',
  demo = false,
  token,
  botUsername,
  webhookSecret,
  publicUrl,
  googleClientId,
  googleClientSecret,
  googleExchange = exchangeGoogleCode,
  rateLimits = { join: 20, session: 120, chat: 40 },
} = {}) {
  const store = openStore(databasePath, demo);
  const { get, all, run, transaction } = store;
  const hasGoogle = Boolean(googleClientId && googleClientSecret && publicUrl);
  const oauthStates = new Map();
  const authCodes = new Map();
  const allowedCorsOrigins = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost']);
  if (publicUrl && URL.canParse(publicUrl)) allowedCorsOrigins.add(new URL(publicUrl).origin);
  function queue(id, room, playerId, message, due = Date.now()) {
    if (!notificationsEnabled(get('SELECT notifyPrefs FROM players WHERE id = ?', playerId)?.notifyPrefs)) return;
    store.queue(id, room, playerId, message, due);
  }
  const inviteLink = (code) => token ? 'https://t.me/' + botUsername + '?start=i_' + code : '/?invite=' + code;
  const RATE_WINDOW = 60000;
  const RATE_MAX_BUCKETS = 10000;
  const rateBuckets = new Map();

  function checkRate(bucket, key, limit) {
    if (!limit || limit <= 0) return;
    const now = Date.now();
    const id = bucket + ':' + key;
    let entry = rateBuckets.get(id);
    if (!entry || entry.resetAt <= now) {
      if (!entry && rateBuckets.size >= RATE_MAX_BUCKETS) {
        for (const [existingKey, existingEntry] of rateBuckets) {
          if (existingEntry.resetAt <= now) rateBuckets.delete(existingKey);
        }
        if (rateBuckets.size >= RATE_MAX_BUCKETS) rateBuckets.delete(rateBuckets.keys().next().value);
      }
      entry = { count: 0, resetAt: now + RATE_WINDOW };
      rateBuckets.set(id, entry);
    }
    entry.count++;
    if (entry.count > limit) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      throw Object.assign(new Error('Слишком много запросов. Подождите немного и попробуйте ещё раз.'), { status: 429, retryAfter });
    }
  }

  function clientIp(request) {
    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      const last = forwarded.split(',').map((part) => part.trim()).filter(Boolean).at(-1);
      if (last) return last;
    }
    return request.socket?.remoteAddress ?? 'local';
  }

  function validateRoomDetails(body) {
    const title = field(body.title, 70);
    const { budget, currency, drawDay, giftDay } = body;
    demand(title && Number.isInteger(budget) && budget >= 1 && budget <= 10000000 && ['KZT', 'RUB', 'USD', 'EUR'].includes(currency),
      400, 'Укажите название, бюджет и валюту.');
    const dates = [body.drawAt, body.giftAt];
    demand(dates.every((value) => typeof value === 'string' || Number.isFinite(value)),
      400, 'Выберите будущую дату вручения, начиная с даты жеребьёвки.');
    const [drawAt, giftAt] = dates.map((value) => new Date(value));
    demand(Number.isFinite(+drawAt) && Number.isFinite(+giftAt) && +giftAt > Date.now() && +giftAt >= +drawAt && +giftAt < Date.now() + 730 * DAY,
      400, 'Выберите будущую дату вручения, начиная с даты жеребьёвки.');
    demand((drawDay === undefined && giftDay === undefined) || (calendarDay(drawDay) && calendarDay(giftDay) && giftDay >= drawDay),
      400, 'Выберите будущую дату вручения, начиная с даты жеребьёвки.');
    return {
      title, budget, currency,
      drawAt: drawAt.toISOString(), giftAt: giftAt.toISOString(),
      drawDay, giftDay,
      autoDraw: Boolean(body.autoDraw),
    };
  }

  function performDraw(room) {
    const players = all('SELECT player FROM members WHERE room = ?', room.id).map(({ player }) => player);
    if (players.length < 3) return { ok: false, error: 'Для жеребьёвки нужны хотя бы три игрока.' };
    const exclusions = all('SELECT first, second FROM exclusions WHERE room = ?', room.id).map(({ first, second }) => [first, second]);
    const pairs = drawNames(players, exclusions);
    if (!pairs) return { ok: false, error: 'С этими исключениями распределить подарки не получается. Измените исключения или пригласите ещё игрока.' };
    for (const [giver, recipient] of pairs) {
      run('INSERT INTO gifts(room, giver, recipient) VALUES(?,?,?)', room.id, giver, recipient);
      if (token) {
        queue('draw:' + room.id + ':' + giver, room.id, giver, 'Жеребьёвка прошла. Откройте свой конверт!');
        queue('gift:' + room.id + ':' + giver, room.id, giver, 'Приближается вручение подарков!', Math.max(Date.now(), +new Date(room.giftAt) - DAY));
      }
    }
    run('UPDATE rooms SET drawn = 1, autoDrawFailed = 0 WHERE id = ?', room.id);
    return { ok: true };
  }

  function processScheduledDraws(now = Date.now()) {
    const cutoff = new Date(now).toISOString();
    const due = all('SELECT id FROM rooms WHERE drawn = 0 AND outcome IS NULL AND autoDraw = 1 AND autoDrawFailed = 0 AND drawAt <= ?', cutoff);
    for (const { id } of due) {
      transaction(() => {
        const room = get('SELECT * FROM rooms WHERE id = ?', id);
        if (!room || room.drawn || room.outcome || !room.autoDraw || room.autoDrawFailed || room.drawAt > cutoff) return;
        const result = performDraw(room);
        if (!result.ok) {
          run('UPDATE rooms SET autoDrawFailed = 1 WHERE id = ?', room.id);
          if (token) {
            queue('autodraw-failed:' + room.id + ':' + room.drawAt, room.id, room.host,
              'Автожеребьёвка не прошла: проверьте участников или исключения в комнате.');
          }
        }
      });
    }
  }
  function miniAppButton(text, parameters = {}) {
    const url = new URL(publicUrl);
    for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
    return { inline_keyboard: [[{ text, web_app: { url: url.href } }]] };
  }

  function roomFor(id, me) {
    const room = get('SELECT rooms.* FROM rooms JOIN members ON rooms.id = members.room WHERE rooms.id = ? AND members.player = ?', id, me.id);
    demand(room, 404, 'Игра не найдена.');
    return room;
  }

  function demandOpen(room) {
    demand(!room.outcome, 409, 'Игра уже закрыта.');
  }

  function roomView(room, me, includeWishlist) {
    const roster = all(`SELECT players.id, players.name, players.avatar, players.deleted, members.wishlist IS NOT NULL AS ready
      FROM members JOIN players ON players.id = members.player
      WHERE members.room = ? ORDER BY members.rowid`, room.id);
    const host = room.host === me.id;
    const { id, code, title, budget, currency, drawAt, giftAt, drawDay, giftDay, drawn, revealed, revealedAt, autoDraw, outcome } = room;
    const thanksUpdatedAt = revealed ? (get('SELECT MAX(thanksAt) AS latest FROM gifts WHERE room = ?', id)?.latest ?? null) : null;
    const wishlistUpdatedAt = drawn ? (get('SELECT MAX(wishlistUpdatedAt) AS latest FROM members WHERE room = ?', id)?.latest ?? null) : null;
    let chatHeads = null;
    let santaBought = false;
    if (drawn && outcome !== 'cancelled') {
      const givingHead = get(`SELECT COALESCE(MAX(messages.id), 0) AS latest FROM messages
        WHERE room = ? AND giver = ? AND side = 'receiving'`, id, me.id)?.latest ?? 0;
      const incomingGift = get('SELECT giver, bought FROM gifts WHERE room = ? AND recipient = ?', id, me.id);
      santaBought = Boolean(incomingGift?.bought);
      const receivingHead = incomingGift ? (get(`SELECT COALESCE(MAX(messages.id), 0) AS latest FROM messages
        WHERE room = ? AND giver = ? AND side = 'giving'`, id, incomingGift.giver)?.latest ?? 0) : 0;
      chatHeads = { giving: givingHead, receiving: receivingHead };
    }
    return {
      id, title, budget, currency, drawAt, giftAt, drawDay, giftDay,
      drawn: Boolean(drawn), autoDraw: Boolean(autoDraw), revealed: Boolean(revealed), revealedAt: revealedAt ?? null, thanksUpdatedAt, wishlistUpdatedAt, chatHeads, santaBought,
      outcome, host, hostId: room.host,
      code, invite: inviteLink(code),
      participants: roster.map((player) => ({ ...displayPlayer(player), ready: Boolean(player.ready) })),
      exclusions: host ? all('SELECT first, second FROM exclusions WHERE room = ? ORDER BY first, second', id) : [],
      progress: host && drawn ? get('SELECT COUNT(*) AS total, SUM(bought) AS bought, SUM(received) AS received FROM gifts WHERE room = ?', id) : null,
      ...(includeWishlist ? { wishlist: ownWishlist(id, me) } : {}),
    };
  }

  function ownWishlist(id, me) {
    const { wishlist } = get(`SELECT COALESCE(members.wishlist, players.defaults) AS wishlist
      FROM members JOIN players ON players.id = members.player WHERE members.room = ? AND members.player = ?`, id, me.id);
    return JSON.parse(wishlist);
  }

  function giftFor(room, me, side) {
    const gift = side === 'giving'
      ? get('SELECT * FROM gifts WHERE room = ? AND giver = ?', room.id, me.id)
      : get('SELECT * FROM gifts WHERE room = ? AND recipient = ?', room.id, me.id);
    demand(gift, 409, 'Жеребьёвка ещё не прошла.');
    return gift;
  }

  async function createSession(request) {
    const body = await readJson(request);
    let me;
    let initialLocale;
    if (typeof body.authCode === 'string' && body.authCode) {
      const entry = authCodes.get(body.authCode);
      authCodes.delete(body.authCode);
      demand(entry && entry.expiresAt > Date.now(), 401, 'Войдите в игру ещё раз.');
      me = get('SELECT * FROM players WHERE id = ? AND deleted = 0', entry.playerId);
      demand(me, 401, 'Войдите в игру ещё раз.');
    } else if (demo && Number.isInteger(body.demo) && demoPlayers[body.demo]) {
      const sample = demoPlayers[body.demo];
      me = store.player('demo:' + body.demo, null, sample.name, sample.avatar);
    } else if (token) {
      const user = verifyTelegram(body.initData, token);
      demand(user, 401, 'Откройте игру внутри Telegram, чтобы войти.');
      me = store.player('tg:' + user.id, String(user.id), field(user.first_name, 40) || 'Санта', demoPlayers[0].avatar);
      initialLocale = normalizeLanguage(user.language_code);
    }
    demand(me, 401, 'Выберите профиль для входа.');
    const locale = body.locale ? normalizeLanguage(body.locale) : me.locale ?? initialLocale;
    if (locale && locale !== me.locale) run('UPDATE players SET locale = ? WHERE id = ?', locale, me.id);
    return { token: store.session(me.id), player: displayPlayer(me) };
  }

  async function registerEmail(request) {
    const body = await readJson(request);
    const name = field(body.name, 40);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    demand(name, 400, 'Укажите имя.');
    demand(email, 400, 'Укажите корректную почту.');
    demand(password.length >= 6 && password.length <= 128, 400, 'Пароль должен быть не короче 6 символов.');
    const identity = 'email:' + email;
    const passwordHash = hashPassword(password);
    const locale = body.locale ? normalizeLanguage(body.locale) : null;
    const me = transaction(() => {
      demand(!get('SELECT 1 FROM players WHERE identity = ?', identity), 409, 'Аккаунт с этой почтой уже существует.');
      const id = randomUUID();
      run('INSERT INTO players(id, identity, telegram, name, avatar, locale, passwordHash) VALUES(?,?,?,?,?,?,?)',
        id, identity, null, name, JSON.stringify(demoPlayers[0].avatar), locale, passwordHash);
      return get('SELECT * FROM players WHERE id = ?', id);
    });
    return { token: store.session(me.id), player: displayPlayer(me) };
  }

  async function loginEmail(request) {
    const body = await readJson(request);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    demand(email && password, 400, 'Укажите почту и пароль.');
    const me = get('SELECT * FROM players WHERE identity = ? AND deleted = 0', 'email:' + email);
    demand(me && verifyPassword(password, me.passwordHash), 401, 'Неверная почта или пароль.');
    const locale = body.locale ? normalizeLanguage(body.locale) : me.locale;
    if (locale && locale !== me.locale) run('UPDATE players SET locale = ? WHERE id = ?', locale, me.id);
    return { token: store.session(me.id), player: displayPlayer(me) };
  }

  function oauthRedirectUrl(platform, params) {
    const query = new URLSearchParams(params).toString();
    return platform === 'app' ? 'secretclaus://auth?' + query : '/?' + query;
  }

  function storeBounded(map, key, value, max = 5000) {
    const now = Date.now();
    if (map.size >= max) {
      for (const [existingKey, existing] of map) {
        if (existing.expiresAt <= now) map.delete(existingKey);
      }
      if (map.size >= max) map.delete(map.keys().next().value);
    }
    map.set(key, value);
  }

  function profileApi(request, path, me, { write, writeJson }) {
    const { method } = request;
    if (path === '/api/profile/language' && method === 'PUT') return writeJson(({ locale }) => {
      demand(['ru', 'kk', 'en'].includes(locale), 400, 'Выберите поддерживаемый язык.');
      run('UPDATE players SET locale = ? WHERE id = ?', locale, me.id);
      return { ok: true };
    });
    if (path === '/api/profile/notifications' && method === 'PUT') return writeJson(({ enabled }) => {
      demand(typeof enabled === 'boolean', 400, 'Выберите настройки уведомлений.');
      run('UPDATE players SET notifyPrefs = ? WHERE id = ?', JSON.stringify({ enabled }), me.id);
      if (!enabled) run('UPDATE notices SET done = 1 WHERE player = ? AND done = 0 AND (due <= ? OR attempts > 0)', me.id, Date.now());
      return { ok: true };
    });
    if (path === '/api/profile/wishlist' && method === 'PUT') return writeJson((body) => {
      run('UPDATE players SET defaults = ? WHERE id = ?', JSON.stringify(cleanWishlist(body)), me.id);
      return { ok: true };
    }, WISHLIST_LIMIT);
    if (path === '/api/profile') {
      if (method === 'GET') {
        const profile = { ...displayPlayer(me), locale: me.locale, notificationsEnabled: notificationsEnabled(me.notifyPrefs) };
        if (new URL(request.url, 'http://local').searchParams.get('summary') === '1') return profile;
        return { ...profile, wishlist: JSON.parse(get('SELECT defaults FROM players WHERE id = ?', me.id).defaults) };
      }
      if (method === 'PUT' || method === 'PATCH') return writeJson((body) => {
        const name = field(body.name, 40);
        const { hero, color, accessory } = body.avatar ?? {};
        const validAvatar = Object.entries({ hero, color, accessory }).every(([group, value]) =>
          typeof value === 'string' && Object.hasOwn(characterChoices[group], value));
        demand(name && validAvatar, 400, 'Укажите имя и настройки персонажа.');
        const avatar = JSON.stringify({ hero, color, accessory });
        if (method === 'PATCH') run('UPDATE players SET name = ?, avatar = ? WHERE id = ?', name, avatar, me.id);
        else run('UPDATE players SET name = ?, avatar = ?, defaults = ? WHERE id = ?', name, avatar,
          JSON.stringify(cleanWishlist(body.wishlist)), me.id);
        return { ok: true };
      }, method === 'PUT' ? WISHLIST_LIMIT : undefined);
      if (method === 'DELETE') return write(() => {
        run('DELETE FROM sessions WHERE player = ?', me.id);
        run('DELETE FROM notices WHERE player = ?', me.id);
        run(`DELETE FROM messages WHERE EXISTS (
          SELECT 1 FROM gifts WHERE gifts.room = messages.room AND gifts.giver = messages.giver
          AND (gifts.giver = ? OR gifts.recipient = ?))`, me.id, me.id);
        run('DELETE FROM members WHERE player = ? AND room IN (SELECT id FROM rooms WHERE drawn = 0 AND outcome IS NULL)', me.id);
        run('UPDATE members SET wishlist = NULL, wishlistUpdatedAt = NULL WHERE player = ?', me.id);
        run('UPDATE gifts SET thanksText = NULL, thanksPhoto = NULL, thanksAt = NULL WHERE recipient = ?', me.id);
        run(`UPDATE rooms SET host = COALESCE((
          SELECT members.player FROM members JOIN players ON players.id = members.player
          WHERE members.room = rooms.id AND players.deleted = 0 AND players.id != ?
          ORDER BY members.rowid LIMIT 1), host) WHERE host = ?`, me.id, me.id);
        run("UPDATE players SET name = 'Игрок удалён', avatar = ?, defaults = '{}', telegram = NULL, identity = NULL, locale = NULL, notifyPrefs = NULL, passwordHash = NULL, deleted = 1 WHERE id = ?",
          JSON.stringify({ hero: 'bear', color: 'lavender', accessory: 'none' }), me.id);
        return { ok: true };
      });
    }
    demand(false, 404, 'Страница не найдена.');
  }

  function roomChat(request, id, me, writeJson) {
    const { method } = request;
    const room = roomFor(id, me);
    const params = new URL(request.url, 'http://local').searchParams;
    const side = params.get('side');
    demand(['giving', 'receiving'].includes(side), 400, 'Выберите диалог.');
    const gift = giftFor(room, me, side);
    const other = side === 'giving' ? gift.recipient : gift.giver;
    if (method === 'GET') {
      const sync = params.get('sync') === '1';
      const after = sync ? Number(params.get('after') ?? 0) : 0;
      demand(Number.isSafeInteger(after) && after >= 0, 400, 'Выберите диалог.');
      const counterpartDeleted = sync && get('SELECT deleted FROM players WHERE id = ?', other).deleted;
      const canSend = !room.outcome && !counterpartDeleted;
      const messages = counterpartDeleted ? [] : all(`SELECT id, side, text, sentAt FROM messages
        WHERE room = ? AND giver = ? AND id > ? ORDER BY id DESC LIMIT 100`, id, gift.giver, after)
        .reverse().map((message) => ({ id: message.id, mine: message.side === side, text: message.text, sentAt: message.sentAt }));
      if (!sync) return messages;
      let otherHead = 0;
      if (room.outcome !== 'cancelled') {
        if (side === 'giving') {
          const incomingGift = get('SELECT giver FROM gifts WHERE room = ? AND recipient = ?', id, me.id);
          otherHead = incomingGift ? (get(`SELECT COALESCE(MAX(messages.id), 0) AS latest FROM messages
            WHERE room = ? AND giver = ? AND side = 'giving'`, id, incomingGift.giver)?.latest ?? 0) : 0;
        } else {
          otherHead = get(`SELECT COALESCE(MAX(messages.id), 0) AS latest FROM messages
            WHERE room = ? AND giver = ? AND side = 'receiving'`, id, me.id)?.latest ?? 0;
        }
      }
      return { canSend, messages,
        ...(otherHead ? { otherHead } : {}),
        ...(room.outcome ? { outcome: room.outcome } : {}),
        ...(counterpartDeleted ? { counterpartDeleted: true } : {}),
      };
    }
    return writeJson((body) => {
      checkRate('chat', me.id, rateLimits.chat);
      demandOpen(roomFor(id, me));
      const text = field(body.text, 1500);
      demand(text, 400, 'Введите сообщение.');
      demand(!get('SELECT deleted FROM players WHERE id = ?', other).deleted, 409, 'Участник удалил свой профиль.');
      run('INSERT INTO messages(room, giver, side, text, sentAt) VALUES(?,?,?,?,?)',
        id, gift.giver, side, text, new Date().toISOString());
      if (token) queue('chat:' + randomUUID(), id, other, 'У вас новое сообщение в Тайном Санте.');
      return { ok: true };
    });
  }

  function roomApi(request, id, action, me, { write, writeJson }) {
    const { method } = request;
    if (!action && method === 'GET') {
      const summary = new URL(request.url, 'http://local').searchParams.get('summary') === '1';
      return roomView(roomFor(id, me), me, !summary);
    }
    if (!action && method === 'PATCH') return writeJson((body) => {
      const room = roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      demandOpen(room);
      demand(!room.drawn, 409, 'Жеребьёвка уже прошла.');
      const details = validateRoomDetails(body);
      run('UPDATE rooms SET title = ?, budget = ?, currency = ?, drawAt = ?, giftAt = ?, drawDay = ?, giftDay = ?, autoDraw = ?, autoDrawFailed = 0 WHERE id = ?',
        details.title, details.budget, details.currency, details.drawAt, details.giftAt,
        details.drawDay ?? null, details.giftDay ?? null, details.autoDraw ? 1 : 0, id);
      return { ok: true };
    });
    if (!action && method === 'DELETE') return write(() => {
      const room = roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      store.deleteRoom(room.id);
      return { ok: true };
    });
    if (action === 'outcome' && method === 'PUT') return writeJson(({ outcome }) => {
      const room = roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      demand(['completed', 'cancelled'].includes(outcome), 400, 'Выберите итог игры.');
      if (room.outcome === outcome) return { ok: true };
      demandOpen(room);
      demand(outcome !== 'completed' || room.drawn, 409, 'Сначала проведите жеребьёвку.');
      run('UPDATE rooms SET outcome = ? WHERE id = ?', outcome, id);
      if (outcome === 'cancelled') {
        run("DELETE FROM notices WHERE room = ? AND done = 0 AND (id LIKE 'gift:%' OR id LIKE 'draw:%' OR id LIKE 'reveal:%' OR id LIKE 'thanks:%')", id);
      } else {
        run("DELETE FROM notices WHERE room = ? AND done = 0 AND (id LIKE 'gift:%' OR id LIKE 'draw:%')", id);
      }
      return { ok: true };
    });
    if (action === 'wishlist' && method === 'GET') {
      roomFor(id, me);
      return ownWishlist(id, me);
    }
    if (action === 'wishlist' && method === 'PUT') return writeJson((body) => {
      demandOpen(roomFor(id, me));
      const wishlist = cleanWishlist(body);
      run('UPDATE members SET wishlist = ?, wishlistUpdatedAt = ? WHERE room = ? AND player = ?',
        JSON.stringify(wishlist), new Date().toISOString(), id, me.id);
      return { ok: true };
    }, WISHLIST_LIMIT);
    if (action === 'exclusions' && ['PUT', 'DELETE'].includes(method)) return writeJson(({ first, second }) => {
      const room = roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      demandOpen(room);
      demand(!room.drawn, 409, 'Жеребьёвка уже прошла.');
      demand(typeof first === 'string' && typeof second === 'string' && first !== second, 400, 'Выберите двух разных игроков.');
      const [one, another] = [first, second].sort();
      demand(get('SELECT COUNT(*) AS count FROM members WHERE room = ? AND player IN (?,?)', id, one, another).count === 2,
        400, 'Оба игрока должны быть в комнате.');
      if (method === 'DELETE') run('DELETE FROM exclusions WHERE room = ? AND first = ? AND second = ?', id, one, another);
      else run('INSERT OR IGNORE INTO exclusions VALUES(?,?,?)', id, one, another);
      run('UPDATE rooms SET autoDrawFailed = 0 WHERE id = ?', id);
      return { ok: true };
    });
    if (action === 'draw' && method === 'POST') return write(() => {
      const room = roomFor(id, me);
      demand(room.host === me.id, 403, 'Жеребьёвку запускает организатор.');
      demandOpen(room);
      if (room.drawn) return { ok: true };
      const result = performDraw(room);
      demand(result.ok, 409, result.error);
      return { ok: true };
    });
    if (action === 'gift' && method === 'GET') {
      const room = roomFor(id, me);
      demand(room.outcome !== 'cancelled', 409, 'Игра отменена');
      const outgoing = giftFor(room, me, 'giving');
      const incoming = giftFor(room, me, 'receiving');
      const recipient = get('SELECT * FROM players WHERE id = ?', outgoing.recipient);
      const { wishlist } = get('SELECT wishlist FROM members WHERE room = ? AND player = ?', id, recipient.id);
      const giver = get('SELECT deleted FROM players WHERE id = ?', incoming.giver);
      return { recipient: displayPlayer(recipient), wishlist: JSON.parse(wishlist ?? '{}'),
        bought: Boolean(outgoing.bought), received: Boolean(incoming.received),
        santaBought: Boolean(incoming.bought), hasSanta: !giver.deleted };
    }
    if (action === 'status' && method === 'PUT') return writeJson(({ status }) => {
      const room = roomFor(id, me);
      demandOpen(room);
      demand(['bought', 'received'].includes(status), 400, 'Выберите статус подарка.');
      const gift = giftFor(room, me, status === 'bought' ? 'giving' : 'receiving');
      const counterpart = status === 'bought' ? gift.recipient : gift.giver;
      demand(!get('SELECT deleted FROM players WHERE id = ?', counterpart).deleted, 409,
        status === 'bought' ? 'Получатель удалил профиль.' : 'Ваш Санта удалил профиль.');
      if (status === 'bought') run('UPDATE gifts SET bought = 1 WHERE room = ? AND giver = ?', room.id, me.id);
      else run('UPDATE gifts SET received = 1 WHERE room = ? AND recipient = ?', room.id, me.id);
      return { ok: true };
    });
    if (action === 'reveal' && method === 'POST') return write(() => {
      const room = roomFor(id, me);
      demand(room.host === me.id, 403, 'Это действие доступно организатору.');
      demand(room.outcome !== 'cancelled', 409, 'Игра отменена');
      demand(room.drawn, 409, 'Сначала проведите жеребьёвку.');
      if (room.revealed) return { ok: true, revealedAt: room.revealedAt };
      const revealedAt = new Date().toISOString();
      run('UPDATE rooms SET revealed = 1, revealedAt = ? WHERE id = ?', revealedAt, id);
      if (token) {
        const players = all('SELECT player FROM members WHERE room = ?', id);
        for (const { player } of players) {
          queue('reveal:' + id + ':' + player, id, player, 'Пары раскрыты! Посмотрите, кто был вашим Тайным Сантой.');
        }
      }
      return { ok: true, revealedAt };
    });
    if (action === 'reveal' && method === 'GET') {
      const room = roomFor(id, me);
      demand(room.outcome !== 'cancelled', 409, 'Игра отменена');
      demand(room.drawn, 409, 'Жеребьёвка ещё не прошла.');
      demand(room.revealed, 409, 'Пары ещё не раскрыты.');
      const rows = all(`SELECT
        g.id AS gId, g.name AS gName, g.avatar AS gAvatar, g.deleted AS gDeleted,
        r.id AS rId, r.name AS rName, r.avatar AS rAvatar, r.deleted AS rDeleted,
        gifts.bought, gifts.received, gifts.thanksText, gifts.thanksPhoto, gifts.thanksAt
        FROM gifts
        JOIN players g ON g.id = gifts.giver
        JOIN players r ON r.id = gifts.recipient
        JOIN members m ON m.room = gifts.room AND m.player = gifts.giver
        WHERE gifts.room = ? ORDER BY m.rowid`, id);
      const pairs = rows.map((row) => ({
        giver: displayPlayer({ id: row.gId, name: row.gName, avatar: row.gAvatar, deleted: row.gDeleted }),
        recipient: displayPlayer({ id: row.rId, name: row.rName, avatar: row.rAvatar, deleted: row.rDeleted }),
        bought: Boolean(row.bought),
        received: Boolean(row.received),
        thanks: row.thanksText ? {
          text: row.thanksText,
          ...(row.thanksPhoto ? { photo: row.thanksPhoto } : {}),
          sentAt: row.thanksAt,
        } : null,
      }));
      const incoming = pairs.find((pair) => pair.recipient.id === me.id);
      demand(incoming, 409, 'Жеребьёвка ещё не прошла.');
      return {
        revealedAt: room.revealedAt,
        mySanta: incoming.giver,
        canThank: !incoming.giver.deleted,
        myThanks: incoming.thanks,
        pairs,
      };
    }
    if (action === 'thanks' && method === 'PUT') return writeJson((body) => {
      const room = roomFor(id, me);
      demand(room.outcome !== 'cancelled', 409, 'Игра отменена');
      demand(room.drawn, 409, 'Жеребьёвка ещё не прошла.');
      demand(room.revealed, 409, 'Пары ещё не раскрыты.');
      const incoming = giftFor(room, me, 'receiving');
      const santa = get('SELECT deleted FROM players WHERE id = ?', incoming.giver);
      demand(!santa.deleted, 409, 'Ваш Санта удалил профиль.');
      const text = field(body.text, 500);
      demand(text, 400, 'Напишите несколько слов благодарности.');
      const photo = validatePhoto(body.photo, 'Загрузите фото через форму благодарности.');
      run('UPDATE gifts SET thanksText = ?, thanksPhoto = ?, thanksAt = ? WHERE room = ? AND recipient = ?',
        text, photo || null, new Date().toISOString(), id, me.id);
      if (token) queue('thanks:' + id + ':' + me.id, id, incoming.giver, 'Ваш получатель отправил благодарность за подарок!');
      return { ok: true };
    }, 32768 + MAX_PHOTO_CHARS);
    if (action === 'chat' && ['GET', 'POST'].includes(method)) {
      return roomChat(request, id, me, writeJson);
    }
    demand(false, 404, 'Страница не найдена.');
  }

  async function api(request, path) {
    const { method } = request;
    if (method === 'GET' && path === '/api/config') {
      return {
        demo,
        telegram: Boolean(token),
        google: hasGoogle,
        emailAuth: true,
        ...(token && botUsername ? { botUsername } : {}),
        demoPlayers: demo ? demoPlayers : [],
      };
    }
    if (method === 'POST' && path === '/api/session') {
      checkRate('session', clientIp(request), rateLimits.session);
      return createSession(request);
    }
    if (method === 'POST' && path === '/api/auth/register') {
      checkRate('session', clientIp(request), rateLimits.session);
      return registerEmail(request);
    }
    if (method === 'POST' && path === '/api/auth/login') {
      checkRate('session', clientIp(request), rateLimits.session);
      return loginEmail(request);
    }

    const auth = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    const me = auth && store.authenticate(auth);
    demand(me, 401, 'Войдите в игру ещё раз.');

    if (method === 'POST' && path === '/api/auth/logout') {
      store.revokeSession(auth);
      return { ok: true };
    }

    function write(action) {
      return transaction(() => {
        demand(store.authenticate(auth), 401, 'Войдите в игру ещё раз.');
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
    if (path === '/api/rooms' && method === 'GET') return all(`SELECT rooms.id, title, budget, currency, drawAt, giftAt,
      drawDay, giftDay, drawn, revealed, outcome, host = ? AS host, (SELECT COUNT(*) FROM members WHERE room = rooms.id) AS count
      FROM rooms JOIN members ON members.room = rooms.id WHERE members.player = ? ORDER BY rooms.rowid DESC`, me.id, me.id);

    if (path === '/api/rooms' && method === 'POST') return writeJson((body) => {
      const { requestId } = body;
      demand(requestId === undefined || requestId === null || (typeof requestId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(requestId)),
        400, 'Не удалось прочитать данные.');
      const details = validateRoomDetails(body);
      if (typeof requestId === 'string') {
        const existing = get('SELECT id FROM rooms WHERE host = ? AND requestId = ?', me.id, requestId);
        if (existing) return { id: existing.id };
      }
      const id = store.createRoom(me.id, {
        ...details,
        requestId: typeof requestId === 'string' ? requestId : null,
      });
      return { id };
    });

    if (method === 'POST' && path === '/api/join') return writeJson(({ code }) => {
      checkRate('join', me.id, rateLimits.join);
      const room = get('SELECT * FROM rooms WHERE code = ? AND EXISTS (SELECT 1 FROM members WHERE room = rooms.id)',
        field(code, 30).toUpperCase());
      demand(room, 404, 'Приглашение не найдено. Проверьте код.');
      if (!get('SELECT 1 FROM members WHERE room = ? AND player = ?', room.id, me.id)) {
        demandOpen(room);
        demand(!room.drawn, 409, 'Жеребьёвка уже прошла. Состав игры закрыт.');
        demand(get('SELECT COUNT(*) AS count FROM members WHERE room = ?', room.id).count < 60, 409, 'В комнате уже 60 участников.');
        run('INSERT INTO members(room, player, wishlist) VALUES(?,?,NULL)', room.id, me.id);
        run('UPDATE rooms SET autoDrawFailed = 0 WHERE id = ?', room.id);
      }
      return { id: room.id };
    });

    const match = path.match(/^\/api\/rooms\/([a-f0-9-]+)(?:\/(wishlist|exclusions|draw|gift|chat|status|outcome|reveal|thanks))?$/);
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
      const pending = all(`SELECT notices.*, players.telegram, players.locale, players.notifyPrefs FROM notices JOIN players ON players.id = notices.player
        WHERE notices.done = 0 AND notices.due <= ? AND players.telegram IS NOT NULL ORDER BY notices.due LIMIT 10`, Date.now());
      for (const notice of pending) {
        if (!get('SELECT 1 FROM notices WHERE id = ? AND done = 0', notice.id)) continue;
        if (!notificationsEnabled(notice.notifyPrefs)) {
          run('UPDATE notices SET done = 1 WHERE id = ?', notice.id);
          continue;
        }
        try {
          await botRequest(token, 'sendMessage', { chat_id: notice.telegram, text: translate(notice.locale, notice.text),
            reply_markup: miniAppButton(translate(notice.locale, 'Открыть игру'), { room: notice.room }) });
          run('UPDATE notices SET done = 1 WHERE id = ?', notice.id);
        } catch (error) {
          const delay = Math.max(error.retryAfter ?? 0, error.permanent ? 3600 : 60 * 2 ** notice.attempts);
          run('UPDATE notices SET attempts = attempts + 1, done = ?, due = ? WHERE id = ?',
            Number(notice.attempts >= 3), Date.now() + delay * 1000, notice.id);
        }
      }
    } finally {
      delivering = false;
    }
  }

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://local');
      const { pathname } = url;
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self'; img-src 'self' data: blob:; base-uri 'none'; object-src 'none'; form-action 'self'");
      const origin = request.headers.origin;
      if (pathname.startsWith('/api/') && typeof origin === 'string' && allowedCorsOrigins.has(origin)) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Santa-Language, ngrok-skip-browser-warning');
        response.setHeader('Access-Control-Max-Age', '86400');
        if (request.method === 'OPTIONS') {
          response.statusCode = 204;
          response.end();
          return;
        }
      }
      if (pathname === '/api/auth/google/start' && request.method === 'GET' && hasGoogle) {
        checkRate('session', clientIp(request), rateLimits.session);
        const platform = url.searchParams.get('platform') === 'app' ? 'app' : 'web';
        const invite = url.searchParams.get('invite')?.match(/^[A-Za-z0-9]{1,30}$/)?.[0] ?? '';
        const state = randomBytes(24).toString('base64url');
        storeBounded(oauthStates, state, { platform, invite, expiresAt: Date.now() + 300000 });
        const redirectUri = new URL('/api/auth/google/callback', publicUrl).href;
        const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        googleUrl.searchParams.set('client_id', googleClientId);
        googleUrl.searchParams.set('redirect_uri', redirectUri);
        googleUrl.searchParams.set('response_type', 'code');
        googleUrl.searchParams.set('scope', 'openid email profile');
        googleUrl.searchParams.set('state', state);
        googleUrl.searchParams.set('prompt', 'select_account');
        response.statusCode = 302;
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('Location', googleUrl.href);
        response.end();
        return;
      }
      if (pathname === '/api/auth/google/callback' && request.method === 'GET' && hasGoogle) {
        const state = url.searchParams.get('state') ?? '';
        const entry = oauthStates.get(state);
        oauthStates.delete(state);
        response.statusCode = 302;
        response.setHeader('Cache-Control', 'no-store');
        if (!entry || entry.expiresAt <= Date.now()) {
          response.setHeader('Location', '/?authError=failed');
          response.end();
          return;
        }
        const errorParam = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        if (errorParam || !code) {
          response.setHeader('Location', oauthRedirectUrl(entry.platform, { authError: errorParam === 'access_denied' ? 'cancelled' : 'failed' }));
          response.end();
          return;
        }
        try {
          const redirectUri = new URL('/api/auth/google/callback', publicUrl).href;
          const profile = await googleExchange({ code, clientId: googleClientId, clientSecret: googleClientSecret, redirectUri });
          const me = store.player('google:' + profile.sub, null, field(profile.name, 40) || 'Санта', demoPlayers[0].avatar);
          const authCode = randomBytes(24).toString('base64url');
          storeBounded(authCodes, authCode, { playerId: me.id, expiresAt: Date.now() + 60000 });
          response.setHeader('Location', oauthRedirectUrl(entry.platform, {
            authCode,
            ...(entry.invite ? { invite: entry.invite } : {}),
          }));
        } catch {
          response.setHeader('Location', oauthRedirectUrl(entry.platform, { authError: 'failed' }));
        }
        response.end();
        return;
      }
      if (pathname === '/privacy' && request.method === 'GET') {
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Secret Claus — Privacy Policy</title></head><body><main><h1>Secret Claus — Политика конфиденциальности / Privacy Policy</h1><p>Приложение «Тайный Санта» (Secret Claus) хранит только минимальные данные, необходимые для игры: отображаемое имя, настройки аватара, списки желаний, анонимные сообщения и статусы подарков.</p><p>При входе через Google используется только обезличенный идентификатор аккаунта и имя; адрес электронной почты Google не передаётся другим участникам. Удалить аккаунт и все связанные данные можно в любой момент в разделе «Настройки → Удалить аккаунт».</p><p>Secret Claus stores only the minimum data needed to run a Secret Santa exchange (display name, avatar look, wishlists, anonymous chat messages, and gift statuses). You can permanently delete your account and all data anytime under Settings → Delete account.</p></main></body></html>`);
        return;
      }
      const staticResponse = serveAsset(pathname, request, response);
      if (staticResponse && await staticResponse) return;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      if (pathname === '/telegram/webhook' && request.method === 'POST' && token && webhookSecret) {
        demand(safeEqual(request.headers['x-telegram-bot-api-secret-token'] ?? '', webhookSecret), 403, 'Недоступно.');
        const { message } = await readJson(request);
        const chat = message?.chat;
        const privateChat = chat?.type === 'private' && Number.isSafeInteger(chat.id) && chat.id > 0;
        const start = typeof message?.text === 'string' && message.text.match(/^\/start(?:\s+(\S+))?\s*$/);
        if (privateChat && start) {
          const invite = start[1]?.match(/^i_([A-Za-z0-9]{1,30})$/)?.[1];
          const text = invite ? 'Вас пригласили сыграть в Тайного Санту.' : 'Откройте Тайного Санту, чтобы создать игру или вступить по коду.';
          const player = get('SELECT locale FROM players WHERE identity = ?', 'tg:' + chat.id);
          const locale = player?.locale ?? message.from?.language_code;
          await botRequest(token, 'sendMessage', { chat_id: chat.id, text: translate(locale, text),
            reply_markup: miniAppButton(translate(locale, invite ? 'Открыть приглашение' : 'Открыть Тайного Санту'), invite ? { invite } : {}) });
        }
        if (privateChat && (message.write_access_allowed || start)) {
          run('UPDATE notices SET due = ? WHERE player IN (SELECT id FROM players WHERE telegram = ?) AND attempts > 0 AND done = 0',
            Date.now(), String(chat.id));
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
      if (response.statusCode === 413) response.setHeader('Connection', 'close');
      if (error.retryAfter) response.setHeader('Retry-After', String(error.retryAfter));
      response.end(JSON.stringify({ error: translate(request.headers['x-santa-language'],
        error.status ? error.message : 'Сервер не смог выполнить запрос. Попробуйте ещё раз.') }));
    }
  });
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateBuckets) {
      if (entry.resetAt <= now) rateBuckets.delete(key);
    }
    for (const [key, entry] of oauthStates) {
      if (entry.expiresAt <= now) oauthStates.delete(key);
    }
    for (const [key, entry] of authCodes) {
      if (entry.expiresAt <= now) authCodes.delete(key);
    }
    try {
      processScheduledDraws(now);
    } catch {
      console.error('Failed to process scheduled draws');
    }
    if (token) processNotices().catch(() => console.error('Failed to process Telegram notifications'));
  }, 12000);
  server.runScheduledDraws = processScheduledDraws;
  server.on('close', () => {
    clearInterval(timer);
    store.database.close();
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { HOST = '127.0.0.1', PORT = '3000', TELEGRAM_BOT_TOKEN: token, TELEGRAM_BOT_USERNAME: botUsername,
    TELEGRAM_WEBHOOK_SECRET: webhookSecret, PUBLIC_URL: publicUrl, GOOGLE_CLIENT_ID: googleClientId,
    GOOGLE_CLIENT_SECRET: googleClientSecret, DEMO_MODE, DATABASE_PATH } = process.env;
  const demo = DEMO_MODE === '1' || process.argv.includes('--demo');
  if (demo && (HOST !== '127.0.0.1' || token)) throw new Error('Демо-режим предназначен для локального запуска без токена.');
  if (!demo && (!token || !/^[a-zA-Z0-9_]+$/.test(botUsername ?? '') || !/^[a-zA-Z0-9_-]{16,256}$/.test(webhookSecret ?? ''))) {
    throw new Error('Укажите токен, username бота без @ и webhook secret длиной от 16 символов.');
  }
  if (!demo && URL.parse(publicUrl ?? '')?.protocol !== 'https:') throw new Error('Укажите PUBLIC_URL с HTTPS.');
  if (!demo && !existsSync(new URL('index.html', frontend))) throw new Error('Соберите интерфейс командой npm run build.');
  makeServer({ databasePath: DATABASE_PATH || (demo ? './data/demo.sqlite' : './data/game.sqlite'), demo, token, botUsername, webhookSecret, publicUrl, googleClientId, googleClientSecret })
    .listen(Number(PORT), HOST, () => console.log('Тайный Санта: http://' + HOST + ':' + PORT + (demo ? ' (локальное демо)' : '')));
}
