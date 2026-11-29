import type { PGlite } from '@electric-sql/pglite';
import { loadPostgresMigrationSources } from '../../src/storage/postgres-migration-sources.ts';
import { applyPostgresMigrations } from '../../src/storage/postgres-migrations.ts';

/** Fixtures use the production history/checksum boundary, including lineage-aware bridges. */
export async function applyPgliteTestMigrations(db: PGlite): Promise<void> {
  await applyPostgresMigrations(
    {
      transaction: (callback) =>
        db.transaction((tx) =>
          callback({
            exec: (sql) => tx.exec(sql),
            query: (sql, params) => tx.query(sql, [...params]),
          }),
        ),
    },
    await loadPostgresMigrationSources(),
    () => 100,
  );
}
