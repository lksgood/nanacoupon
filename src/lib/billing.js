// 구글 청구 금액(앱 관리자 "사용량" 탭 맨 위)의 표시 함수. 유통기한 앱의 src/lib/billing.ts를 옮긴 것이라, 한쪽을 고치면 같이 고친다.
// 서버 함수(expiryPush)가 하루 한 번 BigQuery 결제 내보내기를 조회해 admin/billing 문서 하나에 저장하고,
// 화면은 그 문서만 읽는다. 계산·저장 코드: functions/billing-core.js

/** 금액 표시. 원화는 "1,234원", 0이 아닌데 1원이 안 되면 "1원 미만" */
export function formatMoney(n, currency = 'KRW') {
  if (n == null || !Number.isFinite(n)) return '-'
  const neg = n < 0
  const a = Math.abs(n)
  if (currency === 'KRW') {
    if (a === 0) return '0원'
    if (a < 0.5) return `${neg ? '-' : ''}1원 미만`
    return `${neg ? '-' : ''}${Math.round(a).toLocaleString()}원`
  }
  try {
    return new Intl.NumberFormat('ko-KR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n)
  } catch {
    return `${n.toFixed(2)} ${currency}`
  }
}

/** 구글 서비스 이름 → 앱에서 부르는 이름 */
const SERVICE = {
  'Cloud Run Functions': '서버 함수',
  'Cloud Functions': '서버 함수',
  'Cloud Run': '서버 함수',
  'Cloud Storage': '사진 저장소',
  'App Engine': '데이터베이스',
  'Cloud Firestore': '데이터베이스',
  'Firebase Hosting': '앱 파일',
  'Artifact Registry': '함수 이미지 보관',
  'Cloud Logging': '로그',
  'Cloud Build': '배포 빌드',
  'Cloud Scheduler': '예약 작업',
  'Cloud Monitoring': '사용량 확인',
  BigQuery: '청구 금액 조회(BigQuery)',
}
export function serviceLabel(s) {
  return SERVICE[s] ?? s
}

/** 사용량 단위 → 한국어 */
const UNIT = {
  second: '초',
  'gibibyte second': 'GiB·초',
  'gibibyte month': 'GiB·월',
  'gibibyte hour': 'GiB·시간',
  gibibyte: 'GiB',
  tebibyte: 'TiB',
  count: '번',
  minute: '분',
  hour: '시간',
  request: '번',
  requests: '번',
}
export function formatAmount(amount, unit) {
  const u = UNIT[unit] ?? unit
  const v = Math.abs(amount) >= 100 ? Math.round(amount).toLocaleString() : Number(amount.toFixed(2)).toLocaleString()
  return `${v}${u === '번' || u === '초' || u === '분' || u === '시간' ? '' : ' '}${u}`
}

/** "2026-12" → "2026년 12월" */
export function monthLabel(m) {
  return `${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월`
}
