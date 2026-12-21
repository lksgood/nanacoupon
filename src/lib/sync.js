// 동기화 계획(순수 함수). 쿠폰 1건 단위, 마지막 변경(updatedAt)이 이긴다.
// 시제품은 기기 시계를 쓴다. 실서비스 전에 서버 버전 번호로 바꿀지 정한다.
export function planSync(local, remote) {
  const localById = new Map(local.map((c) => [c.id, c]));
  const remoteById = new Map(remote.map((c) => [c.id, c]));
  const pull = [];
  const push = [];
  for (const r of remote) {
    const l = localById.get(r.id);
    if (!l) pull.push(r);
    else if (r.updatedAt > l.updatedAt) pull.push(r);
    else if (l.updatedAt > r.updatedAt) push.push(l);
    else if (l.dirty) push.push(l);
  }
  for (const l of local) {
    if (!remoteById.has(l.id)) push.push(l);
  }
  return { pull, push };
}

// Firestore에 올릴 필드만 뽑는다(Blob·로컬 전용 값 제외, undefined 금지)
export function toRemote(c) {
  const out = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'dirty' || v === undefined) continue;
    out[k] = v;
  }
  return out;
}
