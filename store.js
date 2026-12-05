import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const demoPlayers = [
  { name: 'Аня', avatar: { hero: 'fox', color: 'peach', accessory: 'scarf' } },
  { name: 'Дима', avatar: { hero: 'bear', color: 'mint', accessory: 'hat' } },
  { name: 'Мира', avatar: { hero: 'penguin', color: 'lavender', accessory: 'scarf' } },
  { name: 'Саша', avatar: { hero: 'fox', color: 'lavender', accessory: 'hat' } },
];

const sessionHash = (token) => createHash('sha256').update(token).digest('hex');

export function openStore(path, demo) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY, identity TEXT UNIQUE, telegram TEXT, name TEXT NOT NULL,
      avatar TEXT NOT NULL, defaults TEXT NOT NULL DEFAULT '{}', deleted INTEGER NOT NULL DEFAULT 0, locale TEXT,
      notifyPrefs TEXT, passwordHash TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, player TEXT NOT NULL REFERENCES players(id), expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_player ON sessions(player);
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, host TEXT NOT NULL REFERENCES players(id),
      title TEXT NOT NULL, budget INTEGER NOT NULL, currency TEXT NOT NULL,
      drawAt TEXT NOT NULL, giftAt TEXT NOT NULL, drawn INTEGER NOT NULL DEFAULT 0, drawDay TEXT, giftDay TEXT,
      outcome TEXT CHECK(outcome IN ('completed', 'cancelled')), requestId TEXT,
      revealed INTEGER NOT NULL DEFAULT 0, revealedAt TEXT,
      autoDraw INTEGER NOT NULL DEFAULT 0, autoDrawFailed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS members (
      room TEXT NOT NULL REFERENCES rooms(id), player TEXT NOT NULL REFERENCES players(id),
      wishlist TEXT, wishlistUpdatedAt TEXT, PRIMARY KEY(room, player)
    );
    CREATE INDEX IF NOT EXISTS members_player ON members(player);
    CREATE TABLE IF NOT EXISTS exclusions (
      room TEXT NOT NULL, first TEXT NOT NULL, second TEXT NOT NULL,
      PRIMARY KEY(room, first, second),
      FOREIGN KEY(room, first) REFERENCES members(room, player) ON DELETE CASCADE,
      FOREIGN KEY(room, second) REFERENCES members(room, player) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS gifts (
      room TEXT NOT NULL, giver TEXT NOT NULL, recipient TEXT NOT NULL,
      bought INTEGER NOT NULL DEFAULT 0, received INTEGER NOT NULL DEFAULT 0,
      thanksText TEXT, thanksPhoto TEXT, thanksAt TEXT,
      PRIMARY KEY(room, giver), UNIQUE(room, recipient),
      FOREIGN KEY(room, giver) REFERENCES members(room, player),
      FOREIGN KEY(room, recipient) REFERENCES members(room, player)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, room TEXT NOT NULL, giver TEXT NOT NULL,
      side TEXT NOT NULL, text TEXT NOT NULL, sentAt TEXT NOT NULL,
      FOREIGN KEY(room, giver) REFERENCES gifts(room, giver)
    );
    CREATE INDEX IF NOT EXISTS thread_messages ON messages(room, giver, id);
    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id), player TEXT NOT NULL REFERENCES players(id),
      text TEXT NOT NULL, due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS pending_notices ON notices(due) WHERE done = 0;
    CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY);
  `);

  const get = (sql, ...args) => database.prepare(sql).get(...args);
  const all = (sql, ...args) => database.prepare(sql).all(...args);
  const run = (sql, ...args) => database.prepare(sql).run(...args);

  function transaction(action) {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    const playerColumns = new Set(all('PRAGMA table_info(players)').map(({ name }) => name));
    if (!playerColumns.has('locale')) database.exec('ALTER TABLE players ADD COLUMN locale TEXT');
    if (!playerColumns.has('notifyPrefs')) database.exec('ALTER TABLE players ADD COLUMN notifyPrefs TEXT');
    if (!playerColumns.has('passwordHash')) database.exec('ALTER TABLE players ADD COLUMN passwordHash TEXT');
    const roomColumns = new Set(all('PRAGMA table_info(rooms)').map(({ name }) => name));
    if (!roomColumns.has('drawDay')) database.exec('ALTER TABLE rooms ADD COLUMN drawDay TEXT');
    if (!roomColumns.has('giftDay')) database.exec('ALTER TABLE rooms ADD COLUMN giftDay TEXT');
    if (!roomColumns.has('outcome')) database.exec("ALTER TABLE rooms ADD COLUMN outcome TEXT CHECK(outcome IN ('completed', 'cancelled'))");
    if (!roomColumns.has('requestId')) database.exec('ALTER TABLE rooms ADD COLUMN requestId TEXT');
    if (!roomColumns.has('revealed')) database.exec('ALTER TABLE rooms ADD COLUMN revealed INTEGER NOT NULL DEFAULT 0');
    if (!roomColumns.has('revealedAt')) database.exec('ALTER TABLE rooms ADD COLUMN revealedAt TEXT');
    if (!roomColumns.has('autoDraw')) database.exec('ALTER TABLE rooms ADD COLUMN autoDraw INTEGER NOT NULL DEFAULT 0');
    if (!roomColumns.has('autoDrawFailed')) database.exec('ALTER TABLE rooms ADD COLUMN autoDrawFailed INTEGER NOT NULL DEFAULT 0');
    database.exec('CREATE UNIQUE INDEX IF NOT EXISTS rooms_host_request ON rooms(host, requestId) WHERE requestId IS NOT NULL');
    const giftColumns = new Set(all('PRAGMA table_info(gifts)').map(({ name }) => name));
    if (!giftColumns.has('thanksText')) database.exec('ALTER TABLE gifts ADD COLUMN thanksText TEXT');
    if (!giftColumns.has('thanksPhoto')) database.exec('ALTER TABLE gifts ADD COLUMN thanksPhoto TEXT');
    if (!giftColumns.has('thanksAt')) database.exec('ALTER TABLE gifts ADD COLUMN thanksAt TEXT');
    const memberColumns = new Set(all('PRAGMA table_info(members)').map(({ name }) => name));
    if (!memberColumns.has('wishlistUpdatedAt')) database.exec('ALTER TABLE members ADD COLUMN wishlistUpdatedAt TEXT');
  });

  function player(identity, telegram, name, avatar) {
    run('INSERT OR IGNORE INTO players(id, identity, telegram, name, avatar) VALUES(?,?,?,?,?)',
      randomUUID(), identity, telegram, name, JSON.stringify(avatar));
    return get('SELECT * FROM players WHERE identity = ?', identity);
  }

  function session(playerId) {
    run('DELETE FROM sessions WHERE expires <= ?', Date.now());
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO sessions VALUES(?,?,?)', sessionHash(token), playerId, Date.now() + 7 * 86400000);
    return token;
  }

  function revokeSession(token) {
    run('DELETE FROM sessions WHERE hash = ?', sessionHash(token));
  }

  function authenticate(token) {
    return get(`SELECT players.id, players.name, players.avatar, players.deleted, players.locale, players.notifyPrefs
      FROM players JOIN sessions ON players.id = sessions.player
      WHERE sessions.hash = ? AND sessions.expires > ? AND players.deleted = 0`, sessionHash(token), Date.now());
  }

  function createRoom(host, details, code = randomBytes(6).toString('hex').toUpperCase()) {
    const id = randomUUID();
    run('INSERT INTO rooms(id, code, host, title, budget, currency, drawAt, giftAt, drawDay, giftDay, requestId, autoDraw) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      id, code, host, details.title, details.budget, details.currency, details.drawAt, details.giftAt,
      details.drawDay ?? null, details.giftDay ?? null, details.requestId ?? null, details.autoDraw ? 1 : 0);
    run('INSERT INTO members(room, player, wishlist) VALUES(?,?,NULL)', id, host);
    return id;
  }

  function deleteRoom(id) {
    run('DELETE FROM messages WHERE room = ?', id);
    run('DELETE FROM gifts WHERE room = ?', id);
    run('DELETE FROM exclusions WHERE room = ?', id);
    run('DELETE FROM notices WHERE room = ?', id);
    run('DELETE FROM members WHERE room = ?', id);
    run('DELETE FROM rooms WHERE id = ?', id);
  }

  const queue = (id, room, playerId, message, due = Date.now()) =>
    run('INSERT OR IGNORE INTO notices(id, room, player, text, due) VALUES(?,?,?,?,?)', id, room, playerId, message, due);

  if (demo) transaction(() => {
    if (get("SELECT 1 FROM metadata WHERE key = 'demo'")) return;
    const players = demoPlayers.map((sample, index) => player('demo:' + index, null, sample.name, sample.avatar));
    const now = Date.now();
    const room = createRoom(players[0].id, {
      title: 'Соседи по снегу', budget: 10000, currency: 'KZT',
      drawAt: new Date(now + 3 * 86400000).toISOString(),
      giftAt: new Date(now + 10 * 86400000).toISOString(),
    }, 'SNOW26');
    const samples = ['Чай с пряностями', 'Тёплые носки', 'Скетчбук', 'Настольная игра'];
    players.forEach(({ id }, index) => {
      const wishlist = JSON.stringify({
        items: [{ title: samples[index], note: 'Буду радоваться всю зиму!', url: '' }],
        avoid: 'Без сильно пахнущих свечей',
      });
      run('UPDATE players SET defaults = ? WHERE id = ?', wishlist, id);
      run('INSERT OR REPLACE INTO members(room, player, wishlist, wishlistUpdatedAt) VALUES(?,?,?,?)',
        room, id, wishlist, new Date(now).toISOString());
    });
    run("INSERT INTO metadata VALUES('demo')");
  });

  return { database, get, all, run, transaction, player, session, revokeSession, authenticate, createRoom, deleteRoom, queue };
}
