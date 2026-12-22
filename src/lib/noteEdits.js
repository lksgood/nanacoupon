// 앱 관리자가 앱에서 고친 업데이트 노트. 앱에 들어 있는 release-notes.json 위에 겹쳐 보여 준다.
// 서버에는 고친 버전만 문서 하나(releaseNotes/edits)에 모아 두어서, 화면을 열 때 문서 1개만 읽는다.
// 관리자가 고치거나 지운 버전은 나중에 release-notes.json이 바뀌어도 그대로 이긴다(유통기한 앱과 같은 동작).
// 사용자가 덮어쓰라고 한 버전만 json에 "overwrite": "표시"를 넣는다. 그 표시를 보기 전에 고친 것은 json이 이기고,
// 그 뒤에 관리자가 다시 고치면(over에 표시가 남는다) 다시 관리자 것이 이긴다. 또 덮어쓰려면 표시를 바꾼다.
export const TITLE_MAX = 40;
export const TEXT_MAX = 500;
const VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export function compareVersionDesc(a, b) {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
}

// 서버나 폰에서 읽은 값에서 형식이 맞는 것만 남긴다. { 버전: { deleted } 또는 { date, title, changes } }
export function cleanEdits(items) {
  const out = {};
  if (!items || typeof items !== 'object' || Array.isArray(items)) return out;
  for (const [version, it] of Object.entries(items)) {
    if (!VERSION_RE.test(version) || !it) continue;
    const over = it.over ? { over: String(it.over) } : {};
    if (it.deleted === true) out[version] = { deleted: true, ...over };
    else if (Array.isArray(it.changes) && it.changes.length) out[version] = { ...over, date: String(it.date ?? ''), title: String(it.title ?? ''), changes: it.changes.map(String) };
  }
  return out;
}

// 보여 줄 목록. 최신 버전이 맨 위
export function mergeNotes(base, edits) {
  const all = new Map(base.map((r) => [r.version, r]));
  for (const [version, { over = '', ...it }] of Object.entries(edits)) {
    const mark = all.get(version)?.overwrite;
    if (mark && mark !== over) continue; // 덮어쓰라고 하기 전에 고친 것
    if (it.deleted) all.delete(version);
    else all.set(version, { ...all.get(version), version, ...it });
  }
  return [...all.values()].sort((a, b) => compareVersionDesc(a.version, b.version));
}

// 저장할 때 지금 앱에 든 덮어쓰기 표시를 같이 적는다
export function withMark(base, version, item) {
  const over = base.find((r) => r.version === version)?.overwrite;
  return over ? { ...item, over } : item;
}

// 새 버전 제안: 가장 최신 버전의 끝자리 + 1
export function nextVersion(latest) {
  if (!latest) return '0.1.0';
  const p = latest.split('.').map(Number);
  return `${p[0]}.${p[1]}.${p[2] + 1}`;
}

// 줄마다 한 가지. 줄 앞에 적은 번호나 점은 뗀다(화면이 점을 붙인다)
export const toChanges = (text) => String(text ?? '').split('\n').map((l) => l.trim().replace(/^(?:\d+[.)]\s+|[·•-]\s*)/, '').trim()).filter(Boolean);

// 적은 내용을 확인한다. 잘못됐으면 { error }, 맞으면 { version, item }
export function readNote({ version, date, title, text }, { isNew = false, versions = [] } = {}) {
  const v = String(version ?? '').trim();
  if (!VERSION_RE.test(v)) return { error: '버전은 0.21.0처럼 숫자와 점으로 적어 주세요.' };
  if (isNew && versions.includes(v)) return { error: `v${v} 노트는 이미 있어요. 그 버전의 수정을 눌러 주세요.` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return { error: '날짜를 골라 주세요.' };
  const t = String(title ?? '').trim();
  if (!t) return { error: '제목을 적어 주세요.' };
  if (t.length > TITLE_MAX) return { error: `제목은 ${TITLE_MAX}자까지 적을 수 있어요.` };
  const changes = toChanges(text);
  if (!changes.length) return { error: '바뀐 내용을 적어 주세요.' };
  if (changes.join('\n').length > TEXT_MAX) return { error: `내용은 ${TEXT_MAX}자까지 적을 수 있어요.` };
  return { version: v, item: { date, title: t, changes } };
}
