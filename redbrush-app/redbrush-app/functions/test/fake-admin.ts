/**
 * Tiny in-memory stand-ins for firebase-admin Firestore + Storage — just the
 * surface post-generator.ts / pinterest.ts use — so their Cloud Functions can
 * be exercised end-to-end in unit tests without the emulator.
 */
type Data = Record<string, unknown>;
export const DB: Record<string, Record<string, Data>> = {};
export const FILES: Record<string, { buf: Buffer; contentType: string }> = {};
let auto = 0;

const DELETE = Symbol('delete');
const ARRAY_UNION = Symbol('arrayUnion');
export const FieldValue = {
  delete: () => ({ [DELETE]: true }),
  arrayUnion: (...items: unknown[]) => ({ [ARRAY_UNION]: items }),
  serverTimestamp: () => new Date().toISOString(),
};

function getPath(o: Data, path: string): unknown {
  return path.split('.').reduce<unknown>((a, k) => (a && typeof a === 'object' ? (a as Data)[k] : undefined), o);
}
function applyValue(target: Data, key: string, v: unknown) {
  const parts = key.split('.');
  let o = target;
  for (const p of parts.slice(0, -1)) { if (!o[p] || typeof o[p] !== 'object') o[p] = {}; o = o[p] as Data; }
  const last = parts[parts.length - 1];
  if (v && typeof v === 'object' && DELETE in (v as object)) { delete o[last]; return; }
  if (v && typeof v === 'object' && ARRAY_UNION in (v as object)) {
    o[last] = [...((o[last] as unknown[]) || []), ...((v as Record<symbol, unknown[]>)[ARRAY_UNION])]; return;
  }
  o[last] = JSON.parse(JSON.stringify(v));
}
function split(path: string) { const i = path.lastIndexOf('/'); return { col: path.slice(0, i), id: path.slice(i + 1) }; }

class DocRef {
  constructor(public col: string, public id: string) {}
  get path() { return `${this.col}/${this.id}`; }
  async get() { return snap(this.col, this.id); }
  async set(v: Data, o?: { merge?: boolean }) {
    const c = (DB[this.col] = DB[this.col] || {});
    const base = o?.merge ? { ...(c[this.id] || {}) } : {};
    for (const [k, val] of Object.entries(v)) applyValue(base, k, val);
    c[this.id] = base;
  }
  async create(v: Data) {
    if (DB[this.col]?.[this.id]) throw new Error('already exists: ' + this.path);
    await this.set(v);
  }
  async update(v: Data) {
    const cur = DB[this.col]?.[this.id];
    if (!cur) throw new Error('not found: ' + this.path);
    for (const [k, val] of Object.entries(v)) applyValue(cur, k, val);
  }
  async delete() { if (DB[this.col]) delete DB[this.col][this.id]; }
}
function snap(col: string, id: string) {
  const d = DB[col]?.[id];
  return { id, exists: !!d, ref: new DocRef(col, id), data: () => (d ? JSON.parse(JSON.stringify(d)) : undefined), get: (f: string) => (d ? getPath(d, f) : undefined) };
}

class Query {
  constructor(public col: string, private filters: Array<[string, string, unknown]> = [], private order: [string, string] | null = null, private lim = 0) {}
  where(f: string, op: string, v: unknown) { return new Query(this.col, [...this.filters, [f, op, v]], this.order, this.lim); }
  orderBy(f: string, dir = 'asc') { return new Query(this.col, this.filters, [f, dir], this.lim); }
  limit(n: number) { return new Query(this.col, this.filters, this.order, n); }
  select() { return this; }
  private rows() {
    let ids = Object.keys(DB[this.col] || {});
    for (const [f, op, v] of this.filters) {
      ids = ids.filter((id) => {
        const x = getPath(DB[this.col][id], f) as string;
        if (x === undefined) return false;
        return op === '==' ? x === v : op === '>=' ? x >= (v as string) : op === '<=' ? x <= (v as string) : false;
      });
    }
    if (this.order) {
      const [f, dir] = this.order;
      ids = ids.filter((id) => getPath(DB[this.col][id], f) !== undefined)
        .sort((a, b) => String(getPath(DB[this.col][a], f)).localeCompare(String(getPath(DB[this.col][b], f))) * (dir === 'desc' ? -1 : 1));
    }
    if (this.lim) ids = ids.slice(0, this.lim);
    return ids.map((id) => snap(this.col, id));
  }
  async get() { const docs = this.rows(); return { docs, size: docs.length, empty: !docs.length, forEach: (f: (d: unknown) => void) => docs.forEach(f) }; }
  count() { return { get: async () => ({ data: () => ({ count: this.rows().length }) }) }; }
  doc(id?: string) { return new DocRef(this.col, id || `auto${++auto}x${Math.random().toString(36).slice(2, 10)}`); }
}

export const firestore = {
  collection: (c: string) => new Query(c),
  doc: (p: string) => { const { col, id } = split(p); return new DocRef(col, id); },
  batch: () => {
    const ops: Array<() => Promise<void>> = [];
    return { set: (r: DocRef, v: Data) => { ops.push(() => r.set(v)); }, update: (r: DocRef, v: Data) => { ops.push(() => r.update(v)); }, commit: async () => { for (const o of ops) await o(); } };
  },
  runTransaction: async <T>(fn: (tx: { get: (r: DocRef) => Promise<unknown>; update: (r: DocRef, v: Data) => void }) => Promise<T>) => {
    const pending: Array<[DocRef, Data]> = [];
    const out = await fn({ get: (r) => r.get(), update: (r, v) => { pending.push([r, v]); } });
    for (const [r, v] of pending) await r.update(v);
    return out;
  },
};

export const bucket = {
  name: 'test-bucket',
  file: (path: string) => ({
    save: async (buf: Buffer, o: { contentType: string }) => { FILES[path] = { buf, contentType: o.contentType }; },
    exists: async () => [!!FILES[path]],
    getMetadata: async () => [{ size: FILES[path]?.buf.length ?? 0, contentType: FILES[path]?.contentType }],
    download: async () => { if (!FILES[path]) throw new Error('no file ' + path); return [FILES[path].buf]; },
  }),
};

export function reset() {
  for (const k of Object.keys(DB)) delete DB[k];
  for (const k of Object.keys(FILES)) delete FILES[k];
}
