// 백업 묶음: 쿠폰 정보 전체를 압축해 문서 하나에 담은 것. 새 폰은 이 문서 1건과 그 뒤에 바뀐 쿠폰만 읽는다.
import * as fb from './firebase.js';

const VERSION = 1;
export const MAX_BYTES = 900 * 1024; // Firestore 문서 하나는 1MB까지

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// rows: 서버와 맞춰 본 쿠폰 전부(삭제 기록 포함). at: 이 서버 시각까지의 변경이 rows에 담겨 있음
export async function saveBundle(uid, rows, at) {
  const plain = new TextEncoder().encode(JSON.stringify(rows.map(({ dirty, ...c }) => c)));
  const data = typeof CompressionStream === 'function' ? await pipe(plain, new CompressionStream('gzip')) : null;
  // 못 만들면 옛 묶음을 남기지 않는다. 묶음이 없으면 새 폰은 전부 읽는다.
  if (!data || data.length > MAX_BYTES) return fb.deleteBundle(uid);
  return fb.putBundle(uid, { v: VERSION, at, count: rows.length, data });
}

// 없거나 깨졌으면 null
export async function loadBundle(uid) {
  const b = await fb.fetchBundle(uid);
  if (!b || b.v !== VERSION || typeof b.at !== 'number' || !b.data) return null;
  try {
    const rows = JSON.parse(new TextDecoder().decode(await pipe(b.data, new DecompressionStream('gzip'))));
    if (!Array.isArray(rows) || rows.length !== b.count || rows.some((r) => !r?.id)) return null;
    return { rows, at: b.at };
  } catch { return null; }
}
