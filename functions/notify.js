// 만료 알림 계산. 서버(Cloud Functions)와 테스트가 같이 쓰는 순수 함수만 둔다.

// 시각 now를 timeZone 기준으로 본 {hour, date('YYYY-MM-DD')}
export function localParts(now, timeZone) {
  let tz = timeZone;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { tz = 'Asia/Seoul'; }
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).reduce((o, p) => { o[p.type] = p.value; return o; }, {});
  return { hour: Number(parts.hour), date: `${parts.year}-${parts.month}-${parts.day}` };
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export function daysBetween(fromDate, toDate) {
  const [a, b, c] = fromDate.split('-').map(Number);
  const [d, e, f] = toDate.split('-').map(Number);
  return Math.round((Date.UTC(d, e - 1, f) - Date.UTC(a, b - 1, c)) / 86400000);
}

// 한 기기에 보낼 알림 문구. 보낼 게 없으면 null.
// coupons: {id, productName, expiryDate, status}, device: {hour, threshold, timeZone}
export function messageFor(device, coupons, now) {
  const { hour, date } = localParts(now, device.timeZone);
  if (hour !== device.hour) return null;
  const live = coupons.filter((c) => c.status === 'active' && isDate(c.expiryDate));
  const today = live.filter((c) => daysBetween(date, c.expiryDate) === 0);
  const soon = live.filter((c) => device.threshold > 0 && daysBetween(date, c.expiryDate) === device.threshold);
  if (!today.length && !soon.length) return null;
  const name = (c) => c.productName || '이름 없는 쿠폰';
  const lines = [];
  if (today.length) lines.push(`오늘 끝나요: ${name(today[0])}${today.length > 1 ? ` 외 ${today.length - 1}개` : ''}`);
  if (soon.length) lines.push(`${device.threshold}일 뒤 끝나요: ${name(soon[0])}${soon.length > 1 ? ` 외 ${soon.length - 1}개` : ''}`);
  const first = today[0] || soon[0];
  return { title: '쿠폰 만료 알림', body: lines.join('\n'), couponId: today.length + soon.length === 1 ? String(first.id) : '' };
}
