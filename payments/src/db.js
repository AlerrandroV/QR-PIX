// Atalhos para a API do D1 (prepare/bind/first/all/run).
export const first = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
export const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];
export async function run(db, sql, ...args) {
  const r = await db.prepare(sql).bind(...args).run();
  return r.meta?.changes ?? 0;
}
