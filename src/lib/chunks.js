// 큰 이미지를 Firestore 문서(1MB 한도)에 들어가게 조각으로 나눈다.
export const CHUNK_BYTES = 700 * 1024;

export function splitChunks(bytes, size = CHUNK_BYTES) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Uint8Array가 필요해요');
  if (size < 1) throw new RangeError('조각 크기가 잘못됐어요');
  const out = [];
  for (let off = 0; off < bytes.length; off += size) out.push(bytes.subarray(off, off + size));
  return out.length ? out : [new Uint8Array(0)];
}

// 조각 순서가 섞여 와도 i로 맞추고, 빠진 조각이 있으면 오류를 낸다.
export function joinChunks(rows) {
  if (!rows.length) throw new Error('조각이 없어요');
  const n = rows[0].n;
  const byIndex = new Map(rows.map((r) => [r.i, r.data]));
  if (byIndex.size !== n) throw Object.assign(new Error(`조각이 모자라요 (${byIndex.size}/${n})`), { code: 'image-incomplete' });
  let total = 0;
  for (let i = 0; i < n; i++) {
    if (!byIndex.has(i)) throw Object.assign(new Error('조각 번호가 맞지 않아요'), { code: 'image-incomplete' });
    total += byIndex.get(i).length;
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (let i = 0; i < n; i++) { out.set(byIndex.get(i), off); off += byIndex.get(i).length; }
  return out;
}
