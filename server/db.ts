import { db, pool, nowUtcIso } from '../src/db/index.ts';

export { db, pool, nowUtcIso };

export type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

export async function withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => fn(tx));
}
