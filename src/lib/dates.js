// 날짜 계산. 유효기간은 'YYYY-MM-DD' 로컬 날짜 문자열이고, 해당일 23:59(기기 시간대)까지 유효.
export const DAY_MS = 86400000;
export const TRASH_DAYS = 30;

const pad = (n) => String(n).padStart(2, '0');

export function toDateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 'YYYY-MM-DD'가 실제로 있는 날짜인지 확인(윤년·월말 포함)
export function isValidDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

// 오늘 0시 기준 남은 날. 오늘이 만료일이면 0, 어제까지였으면 -1. 만료일 없으면 null.
export function daysLeft(expiry, now = new Date()) {
  if (!expiry || !isValidDateStr(expiry)) return null;
  const [y, m, d] = expiry.split('-').map(Number);
  const end = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((end - today) / DAY_MS);
}

// ≤3일 urgent, ≤7일 soon, 그 밖 later, 지남 expired, 만료일 없음 none
export function urgency(days) {
  if (days === null || days === undefined) return 'none';
  if (days < 0) return 'expired';
  if (days <= 3) return 'urgent';
  if (days <= 7) return 'soon';
  return 'later';
}

export function formatDday(days) {
  if (days === null || days === undefined) return '';
  if (days < 0) return '기간 지남';
  if (days === 0) return 'D-day';
  return `D-${days}`;
}

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

// 앱에 보이는 날짜는 모두 이 모양. 예: 2026.12.21 (월)
export function formatDay(ts) {
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} (${DOW[d.getDay()]})`;
}

// 'YYYY-MM-DD'를 같은 모양으로. 날짜가 아니면 받은 글자 그대로
export function formatDate(s) {
  if (!isValidDateStr(s)) return String(s ?? '');
  const [y, m, d] = s.split('-').map(Number);
  return formatDay(new Date(y, m - 1, d).getTime());
}

export function formatExpiry(expiry) {
  return isValidDateStr(expiry) ? `${formatDate(expiry)}까지` : '기한 없음';
}

// 휴지통: 보낸 뒤 30일이 지나면 영구 삭제 대상
export function isTrashDue(trashedAt, now = Date.now()) {
  return now - trashedAt >= TRASH_DAYS * DAY_MS;
}
// 휴지통에 보여 줄 완전히 지워지는 날과 남은 날. 옆에 적는 날짜와 어긋나지 않게 남은 날은 달력으로 센다
export function trashDueText(trashedAt, now = new Date()) {
  if (!trashedAt || !Number.isFinite(trashedAt)) return null;
  const due = trashedAt + TRASH_DAYS * DAY_MS;
  const left = daysLeft(toDateStr(new Date(due)), now);
  return { day: formatDay(due), left: left > 0 ? `${left}일 남음` : '오늘 지워져요' };
}

// 캡처 글자에서 날짜 찾기용(시제품: 바코드 번호 외 자동 입력은 안 하지만 수동 입력 보조)
export function parseLooseDate(text) {
  const m = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(text || '');
  if (!m) return '';
  const s = `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  return isValidDateStr(s) ? s : '';
}

// 이 폰 시각으로 hour시(0~23)가 서울에서는 몇 시인지. 알림 서버가 서울 시각으로 받을 폰을 찾는다.
export function seoulHour(hour, now = new Date()) {
  const d = new Date(now);
  d.setHours(hour, 0, 0, 0);
  return new Date(d.getTime() + 9 * 3600000).getUTCHours();
}

// 0~23시를 '오전 9시'처럼. 헷갈리기 쉬운 0시와 12시는 밤과 낮을 붙인다
export function hourLabel(hour) {
  if (hour === 0) return '밤 12시';
  if (hour === 12) return '낮 12시';
  return `${hour < 12 ? '오전' : '오후'} ${hour % 12}시`;
}
