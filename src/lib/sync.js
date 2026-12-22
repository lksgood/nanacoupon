// 동기화 계획(순수 함수). 쿠폰 1건 단위, 마지막 변경(updatedAt, 기기 시계)이 이긴다.
// full: remote가 서버의 전부인지(false면 지난번 뒤에 바뀐 것만).
// tidied: 이 폰이 못 본 삭제 기록이 서버에서 정리됐을 수 있는지. 그때만 '서버에 없음'을 '지워짐'으로 본다.
export function planSync(local, remote, { full = true, tidied = false } = {}) {
  const localById = new Map(local.map((c) => [c.id, c]));
  const remoteById = new Map(remote.map((c) => [c.id, c]));
  const pull = [];
  const push = [];
  const drop = []; // 이 폰에서도 지울 것
  for (const r of remote) {
    const l = localById.get(r.id);
    if (!l) pull.push(r);
    else if (r.updatedAt > l.updatedAt) pull.push(r);
    else if (l.updatedAt > r.updatedAt) push.push(l);
    else if (l.dirty) push.push(l);
  }
  for (const l of local) {
    if (remoteById.has(l.id)) continue;
    if (l.dirty) push.push(l); // 아직 못 올린 변경은 언제나 올린다
    else if (!full) continue; // 안 바뀐 쿠폰
    else if (l.purged || tidied) drop.push(l);
    else push.push(l); // 까닭 없이 서버에서 사라졌으면 다시 올린다
  }
  return { pull, push, drop };
}

// Firestore에 올릴 필드만 뽑는다(Blob·로컬 전용 값 제외, syncedAt은 서버가 찍음, undefined 금지)
export function toRemote(c) {
  const out = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'dirty' || k === 'syncedAt' || v === undefined) continue;
    out[k] = v;
  }
  return out;
}
