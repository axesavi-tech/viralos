/* A tiny in-memory stand-in for the Supabase query builder, enough for route logic tests:
   from().select().eq().not().in().gte().order().limit().maybeSingle()/single(), insert(), upsert(), delete(), rpc(). */
type Row = Record<string, any>;
export function fakeDb(tables: Record<string, Row[]> = {}, rpcs: Record<string, (args: any) => any> = {}, defaults: Record<string, () => Row> = {}) {
  const log: { table: string; op: string; row?: any }[] = [];
  function q(table: string) {
    let rows = () => (tables[table] ||= []);
    const filters: ((r: Row) => boolean)[] = []; let order: [string, boolean] | null = null; let lim = Infinity; let mode: "select" | "delete" | "update" = "select"; let patch: Row = {};
    const run = () => { let out = rows().filter((r) => filters.every((f) => f(r))); if (order) { const [k, asc] = order; out = [...out].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (asc ? 1 : -1)); } return out.slice(0, lim); };
    const api: any = {
      select: () => api, eq: (k: string, v: any) => (filters.push((r) => r[k] === v), api), neq: (k: string, v: any) => (filters.push((r) => r[k] !== v), api),
      in: (k: string, v: any[]) => (filters.push((r) => v.includes(r[k])), api), is: (k: string, v: any) => (filters.push((r) => (r[k] ?? null) === v), api), gte: (k: string, v: any) => (filters.push((r) => r[k] >= v), api), lte: (k: string, v: any) => (filters.push((r) => r[k] <= v), api),
      not: (k: string, op: string, v: any) => (filters.push((r) => (op === "is" && v === null ? r[k] != null : r[k] !== v)), api),
      order: (k: string, o: { ascending?: boolean } = {}) => ((order = [k, o.ascending !== false]), api), limit: (n: number) => ((lim = n), api), range: (a: number, b: number) => ((lim = b - a + 1), api),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }), single: async () => { const r = run()[0]; return r ? { data: r, error: null } : { data: null, error: { message: "not found" } }; },
      insert: (row: Row | Row[]) => { const list = (Array.isArray(row) ? row : [row]).map((r, i) => ({ id: r.id ?? `${table}-${rows().length + i + 1}`, created_at: new Date(Date.now() + rows().length + i).toISOString(), ...(defaults[table]?.() || {}), ...r })); rows().push(...list); list.forEach((r) => log.push({ table, op: "insert", row: r }));
        const res: any = { data: list, error: null }; res.select = () => ({ single: async () => ({ data: list[0], error: null }) }); res.then = (f: any, g: any) => Promise.resolve({ data: list, error: null }).then(f, g); return res; },
      upsert: (row: Row | Row[]) => { (Array.isArray(row) ? row : [row]).forEach((r) => { rows().push(r); log.push({ table, op: "upsert", row: r }); }); return Promise.resolve({ data: null, error: null }); },
      update: (p: Row) => { mode = "update"; patch = p; return api; },
      delete: () => { mode = "delete"; return api; },
      then: (f: any, g: any) => { if (mode === "delete") { const kill = new Set(run()); tables[table] = rows().filter((r) => !kill.has(r)); log.push({ table, op: "delete" }); return Promise.resolve({ data: null, error: null }).then(f, g); }
        if (mode === "update") { run().forEach((r) => Object.assign(r, patch)); log.push({ table, op: "update", row: patch }); return Promise.resolve({ data: null, error: null }).then(f, g); }
        return Promise.resolve({ data: run(), error: null }).then(f, g); },
    };
    return api;
  }
  return { sb: { from: q, rpc: async (name: string, args: any) => (rpcs[name] ? { data: await rpcs[name](args), error: null } : { data: null, error: { message: "no rpc " + name } }) } as any, tables, log };
}
