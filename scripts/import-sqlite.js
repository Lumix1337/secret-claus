import { DatabaseSync } from 'node:sqlite';
import { postgresPool } from '../database.js';

const tables = [
  ['players', ['id', 'identity', 'telegram', 'name', 'avatar', 'defaults', 'deleted', 'locale'], ['id']],
  ['sessions', ['hash', 'player', 'expires'], ['hash']],
  ['rooms', ['id', 'code', 'host', 'title', 'budget', 'currency', 'drawAt', 'giftAt', 'drawn', 'drawDay', 'giftDay', 'outcome', 'position'], ['position']],
  ['members', ['room', 'player', 'wishlist', 'position'], ['position']],
  ['exclusions', ['room', 'first', 'second'], ['room', 'first', 'second']],
  ['gifts', ['room', 'giver', 'recipient', 'bought', 'received'], ['room', 'giver']],
  ['messages', ['id', 'room', 'giver', 'side', 'text', 'sentAt'], ['id']],
  ['notices', ['id', 'room', 'player', 'text', 'due', 'attempts', 'done'], ['id']],
  ['metadata', ['key'], ['key']],
];

const quote = (name) => '"' + name + '"';

async function importSnapshot(path, pool) {
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    source.exec('BEGIN');
    if (source.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
        source.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('SQLite snapshot failed its integrity check.');
    }
    if (source.prepare("SELECT 1 FROM players WHERE identity LIKE 'demo:%' LIMIT 1").get()) {
      throw new Error('Use the production snapshot. The selected SQLite file contains demo profiles.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(52027, 1)');
      const counts = {};
      for (const [table] of tables) {
        const { rows } = await client.query('SELECT 1 FROM ' + table + ' LIMIT 1');
        if (rows.length) throw new Error('PostgreSQL destination must be empty. Found rows in ' + table + '.');
      }

      for (const [table, columns, keys] of tables) {
        const fields = columns.map(quote).join(', ');
        const sqliteFields = columns.map((column) => column === 'position' ? 'rowid AS position' : quote(column)).join(', ');
        const sqliteOrder = keys.map(quote).join(', ');
        const postgresOrder = keys.map((key) =>
          quote(key) + (key === 'position' || table === 'messages' ? '' : ' COLLATE "C"')).join(', ');
        const orderedSource = source.prepare('SELECT ' + sqliteFields + ' FROM ' + table + ' ORDER BY ' + sqliteOrder);
        const parameters = columns.map((_, index) => '$' + (index + 1)).join(', ');
        const insert = 'INSERT INTO ' + table + ' (' + fields + ') VALUES (' + parameters + ')';
        for (const row of orderedSource.iterate()) {
          await client.query(insert, columns.map((column) => row[column]));
        }

        const { rows } = await client.query('SELECT ' + fields + ' FROM ' + table + ' ORDER BY ' + postgresOrder);
        let index = 0;
        for (const row of orderedSource.iterate()) {
          if (columns.some((column) => rows[index]?.[column] !== row[column])) {
            throw new Error('Data verification failed for ' + table + '.');
          }
          index++;
        }
        if (rows.length !== index) throw new Error('Row count verification failed for ' + table + '.');
        counts[table] = index;
      }

      for (const [table, column] of [['rooms', 'position'], ['members', 'position'], ['messages', 'id']]) {
        await client.query(
          'SELECT setval(pg_get_serial_sequence($1, $2), COALESCE(MAX(' + column + '), 1), COUNT(*) > 0) FROM ' + table,
          ['secret_claus.' + table, column],
        );
      }
      await client.query('COMMIT');
      return counts;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } finally {
    source.close();
  }
}

const [path] = process.argv.slice(2);
if (!path || !process.env.DATABASE_URL) {
  console.error('Usage: set DATABASE_URL in a private environment file, then run npm run db:import -- /path/to/snapshot.sqlite');
  process.exitCode = 1;
} else {
  let pool;
  try {
    pool = postgresPool(process.env.DATABASE_URL, process.env.DATABASE_CA_FILE);
    console.log('Verified imported rows:', JSON.stringify(await importSnapshot(path, pool)));
  } catch (error) {
    // A PostgreSQL error detail can contain personal data or other input values.
    const summary = error.code ? error.code : error instanceof TypeError ? error.name : error.message;
    console.error('Import failed:', summary);
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
