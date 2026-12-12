import { Pool } from 'pg';

const globalForPg = globalThis as unknown as { __dcPool?: Pool; __dcSchemaReady?: Promise<void> };

export function getPool(): Pool {
  if (!globalForPg.__dcPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL environment variable is not set.');
    const pool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 15_000,
      keepAlive: true,
    });
    pool.on('error', err => {
      console.error('[pg pool] idle client error:', err.message);
    });
    globalForPg.__dcPool = pool;
  }
  return globalForPg.__dcPool;
}

export async function queryWithRetry<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  values?: unknown[],
) {
  const pool = getPool();
  try {
    return await pool.query<T>(text, values);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'ETIMEDOUT') {
      return await pool.query<T>(text, values);
    }
    throw err;
  }
}

export async function ensureSchema(): Promise<void> {
  if (!globalForPg.__dcSchemaReady) {
    globalForPg.__dcSchemaReady = (async () => {
      const pool = getPool();
      const ddl = `
        CREATE TABLE IF NOT EXISTS dc_user_snapshots (
          user_id TEXT PRIMARY KEY,
          sqlite_dump BYTEA NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS dc_provider_keys (
          user_id TEXT NOT NULL,
          provider_id TEXT NOT NULL,
          encrypted_key TEXT NOT NULL,
          credential_revision TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, provider_id)
        );
        CREATE TABLE IF NOT EXISTS dc_notes (
          id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          session_id TEXT NOT NULL,
          title TEXT NOT NULL,
          provider_id TEXT NOT NULL,
          document_json JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, id)
        );
        CREATE INDEX IF NOT EXISTS dc_notes_user_session_idx ON dc_notes (user_id, session_id, created_at DESC);
      `;
      try {
        await pool.query(ddl);
      } catch (err) {
        if ((err as { code?: string })?.code === 'ECONNRESET') {
          await pool.query(ddl);
        } else {
          throw err;
        }
      }
    })().catch(err => {
      globalForPg.__dcSchemaReady = undefined;
      throw err;
    });
  }
  return globalForPg.__dcSchemaReady;
}
