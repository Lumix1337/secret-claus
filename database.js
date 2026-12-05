import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const { Pool, types } = pg;
const schema = 'secret_claus';

export function postgresPool(connectionString, caFile) {
  const url = new URL(connectionString);
  const localSocket = url.searchParams.get('host')?.startsWith('/') && ['localhost', '127.0.0.1'].includes(url.hostname);
  for (const name of ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(name);
  const pool = new Pool({
    connectionString: url.href,
    ssl: localSocket ? false : { rejectUnauthorized: true, ...(caFile && { ca: readFileSync(caFile, 'utf8') }) },
    max: 5,
    connectionTimeoutMillis: 7000,
    onConnect: (client) => client.query('SET search_path TO ' + schema),
    types: {
      getTypeParser(oid, format) {
        if (oid !== 20 || format === 'binary') return types.getTypeParser(oid, format);
        return (value) => {
          const result = Number(value);
          if (!Number.isSafeInteger(result)) throw new RangeError('PostgreSQL integer exceeds JavaScript safe range');
          return result;
        };
      },
    },
  });
  pool.on('error', (error) => console.error('PostgreSQL idle connection error', error.code ?? error.name));
  return pool;
}

export function postgresQueries(pool) {
  const transactionClient = new AsyncLocalStorage();

  function query(sql, values) {
    let index = 0;
    // Only fixed application SQL reaches here. User text travels in values.
    const statement = sql.replace(/\?/g, () => '$' + ++index);
    return (transactionClient.getStore() ?? pool).query(statement, values);
  }

  return {
    position: 'position',
    get: async (sql, ...values) => (await query(sql, values)).rows[0],
    all: async (sql, ...values) => (await query(sql, values)).rows,
    run: (sql, ...values) => query(sql, values),
    close: () => pool.end(),
    async transaction(action) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // The SQLite backend serialized writers. Preserve this for draws, joins and session revocation.
        await client.query('SELECT pg_advisory_xact_lock(52027, 1)');
        const result = await transactionClient.run(client, action);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export function sqliteQueries(database) {
  const inTransaction = new AsyncLocalStorage();
  let tail = Promise.resolve();

  function enqueue(action) {
    const job = tail.then(action);
    tail = job.catch(() => {});
    return job;
  }

  function query(method, sql, values) {
    const action = () => database.prepare(sql)[method](...values);
    return inTransaction.getStore() ? action() : enqueue(action);
  }

  return {
    position: 'rowid',
    get: (sql, ...values) => query('get', sql, values),
    all: (sql, ...values) => query('all', sql, values),
    run: (sql, ...values) => query('run', sql, values),
    close: () => enqueue(() => database.close()),
    transaction(action) {
      return enqueue(async () => {
        database.exec('BEGIN IMMEDIATE');
        try {
          const result = await inTransaction.run(true, action);
          database.exec('COMMIT');
          return result;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      });
    },
  };
}
