import type { ApiKeyRecord } from '../../../desktop/src/main/auth/api-key-store';
import { decryptSecret, encryptSecret } from './crypto';
import { ensureSchema, getPool } from './db';

/** Per-user encrypted API key store backed by Neon Lakebase Postgres. */
export class PostgresApiKeyStore {
  private current: ApiKeyRecord | undefined;

  constructor(private userId: string, private providerId: string) {}

  async hydrate(): Promise<void> {
    await ensureSchema();
    const res = await getPool().query<{ encrypted_key: string; credential_revision: string }>(
      'SELECT encrypted_key, credential_revision FROM dc_provider_keys WHERE user_id = $1 AND provider_id = $2',
      [this.userId, this.providerId],
    );
    const row = res.rows[0];
    if (!row) {
      this.current = undefined;
      return;
    }
    this.current = {
      key: decryptSecret(row.encrypted_key),
      credentialRevision: row.credential_revision,
    };
  }

  has(): boolean {
    return this.current !== undefined;
  }

  load(): ApiKeyRecord | undefined {
    return this.current ? { ...this.current } : undefined;
  }

  stage(record: ApiKeyRecord) {
    const previous = this.current;
    let committed = false;
    return {
      commit: () => {
        this.current = { ...record };
        committed = true;
        const encrypted = encryptSecret(record.key);
        void ensureSchema().then(() =>
          getPool().query(
            `INSERT INTO dc_provider_keys (user_id, provider_id, encrypted_key, credential_revision, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (user_id, provider_id)
             DO UPDATE SET encrypted_key = EXCLUDED.encrypted_key, credential_revision = EXCLUDED.credential_revision, updated_at = NOW()`,
            [this.userId, this.providerId, encrypted, record.credentialRevision],
          ),
        );
      },
      rollback: () => {
        if (!committed) this.current = previous;
      },
    };
  }

  clear(): void {
    this.current = undefined;
    void ensureSchema().then(() =>
      getPool().query('DELETE FROM dc_provider_keys WHERE user_id = $1 AND provider_id = $2', [this.userId, this.providerId]),
    );
  }
}
