// Firestore(firebase-admin)의 doc().get/set/delete만 흉내 내는 메모리 저장소. 진짜처럼 값 없는 칸(undefined)은 거부한다
const hasUndefined = (x) => x === undefined || (x !== null && typeof x === 'object' && Object.values(x).some(hasUndefined));

export function memDb() {
  const docs = new Map();
  const count = { reads: 0, writes: 0, deletes: 0 };
  const snap = (path) => {
    const v = docs.has(path) ? structuredClone(docs.get(path)) : undefined;
    return { exists: v !== undefined, data: () => v, get: (k) => v?.[k] };
  };
  const doc = (path) => ({
    path,
    get: async () => { count.reads += 1; return snap(path); },
    set: async (v) => { if (hasUndefined(v)) throw new Error('undefined 값은 저장할 수 없어요'); count.writes += 1; docs.set(path, structuredClone(v)); },
    delete: async () => { count.deletes += 1; docs.delete(path); },
  });
  const recursiveDelete = async (ref) => { for (const p of [...docs.keys()]) if (p === ref.path || p.startsWith(`${ref.path}/`)) docs.delete(p); };
  return { doc, recursiveDelete, count, docs };
}
