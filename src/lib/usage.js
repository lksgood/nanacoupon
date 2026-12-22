// Firebase 사용량(앱 관리자 화면 "사용량" 탭)의 한도·단가·표시 함수. 유통기한 앱의 src/lib/usage.ts를 옮긴 것이라, 한쪽을 고치면 같이 고친다.
// 서버 함수(expiryPush)가 매시 정각에 Google Cloud에서 숫자를 모아 admin/usage 문서 하나에 저장하고,
// 화면은 그 문서만 읽는다(앱은 Google Cloud에 직접 접속하지 않음). 계산·저장 코드: functions/usage-core.js

const MiB = 1024 ** 2
const GiB = 1024 ** 3

/** 무료 한도. Google이 한도를 알려 주는 API가 없어서 직접 적어 둠(2026-12-15 확인) */
export const FREE = {
  fsReads: 50_000, // 하루
  fsWrites: 20_000, // 하루
  fsDeletes: 20_000, // 하루
  fsStored: 1 * GiB,
  stStored: 5 * GiB, // 미국 리전 firebasestorage.app 버킷, 한 달 평균
  stClassA: 5_000, // 한 달(올리기·목록 등)
  stClassB: 50_000, // 한 달(내려받기·정보 읽기)
  stDownload: 100 * GiB, // 한 달
  fnCalls: 2_000_000, // 한 달
  fnCpuSeconds: 180_000, // 한 달 vCPU-초
  fnMemGibSeconds: 360_000, // 한 달 GiB-초
  schedulerJobs: 3, // 결제 계정당
  hostingStored: 10 * GiB,
  hostingDaily: 360 * MiB, // 하루 내려받는 양
  artifacts: 500 * MiB, // 함수 이미지 보관
  buildMinutes: 2_500, // 한 달(결제 계정당)
  logs: 50 * GiB, // 한 달 들어온 로그
  authUsers: 50_000, // 한 달 로그인 사용자
  bqScanned: 1024 * GiB, // 한 달 조회로 훑은 양 1TiB(결제 계정당)
  bqStored: 10 * GiB, // 한 달 평균 저장량
}

/**
 * 무료 한도를 넘었을 때 단가(미국 달러, 구글 공개 요금표 2026-12 확인). "더 쓰면 얼마" 추정에만 쓴다.
 * 데이터베이스는 공개 기본 요금(지역 차이 반영 안 함), 서버 함수는 서울(2등급) 요금. 실제 청구는 "청구 금액" 탭이 정확하다.
 * per = 화면에 쓰는 묶음 단위, usd = 그 묶음 값
 */
export const PRICE = {
  fsReads: { per: '10만 번 더 읽으면', usd: 0.03 }, // $0.03/10만
  fsWrites: { per: '10만 번 더 쓰면', usd: 0.09 },
  fsDeletes: { per: '10만 번 더 지우면', usd: 0.01 },
  fsStored: { per: '1GB 더 저장하면 한 달에', usd: 0.15 }, // $0.000205479/GiB-시간 × 730
  stStored: { per: '1GB 더 저장하면 한 달에', usd: 0.02 }, // us-west1 Standard $0.000027397/GiB-시간
  stClassA: { per: '1,000번 더 올리면', usd: 0.005 },
  stClassB: { per: '1만 번 더 보면', usd: 0.004 }, // $0.0004/1,000
  stDownload: { per: '1GB 더 내려받으면', usd: 0.12 }, // 인터넷으로 나가는 양(아시아·전 세계 0~10TiB)
  hostingStored: { per: '1GB 더 저장하면 한 달에', usd: 0.026 },
  hostingDaily: { per: '1GB 더 내려받으면', usd: 0.15 },
  fnCalls: { per: '100만 번 더 부르면', usd: 0.4 },
  fnCpuSeconds: { per: '1만 초 더 쓰면', usd: 0.0000336 * 10_000 }, // 서울(2등급) vCPU-초
  fnMemGibSeconds: { per: '1만 GiB·초 더 쓰면', usd: 0.0000035 * 10_000 },
  schedulerJobs: { per: '예약 1개 더 두면 한 달에', usd: 0.1 },
  artifacts: { per: '1GB 더 보관하면 한 달에', usd: 0.1 },
  buildMinutes: { per: '100분 더 빌드하면', usd: 0.006 * 100 },
  logs: { per: '1GB 더 쌓으면', usd: 0.5 },
  authUsers: { per: '1명 더 로그인하면', usd: 0.0055 },
  bqScanned: { per: '1TB 더 조회하면', usd: 6.25 },
}
/** 결제 데이터에 환율이 없을 때 쓰는 대략 환율(1달러 = 원) */
export const FALLBACK_KRW_PER_USD = 1450

/** 리전이 따로 없는 서비스(전 세계에서 나눠 처리) */
export const GLOBAL_LABEL = '전 세계(리전 없음)'

/** 리전 이름(자주 쓰는 곳만, 나머지는 코드만 보여 줌) */
const REGION_NAME = {
  'asia-northeast3': '서울',
  'asia-northeast1': '도쿄',
  'asia-northeast2': '오사카',
  'asia-east1': '타이완',
  'asia-southeast1': '싱가포르',
  'us-west1': '미국 오리건',
  'us-central1': '미국 아이오와',
  'us-east1': '미국 사우스캐롤라이나',
  'us-east4': '미국 버지니아',
  'europe-west1': '벨기에',
  'nam5': '미국 여러 곳',
  'eur3': '유럽 여러 곳',
  'us': '미국 여러 곳',
  'asia': '아시아 여러 곳',
  'eu': '유럽 여러 곳',
  'global': '전 세계',
}

/** "서울(asia-northeast3)" */
export function regionLabel(code) {
  if (Array.isArray(code)) return code.map((c) => regionLabel(c)).filter(Boolean).join(', ')
  if (!code) return ''
  const c = code.toLowerCase()
  return REGION_NAME[c] ? `${REGION_NAME[c]}(${c})` : c
}

/** 사진 저장소 무료 한도를 받는 리전 */
export const STORAGE_FREE_REGIONS = ['us-west1', 'us-central1', 'us-east1']

/** 태평양 날짜 "2026-12-14" → "12. 14.(일)" */
export function dayLabel(day) {
  const [y, m, d] = day.split('-').map(Number)
  const w = '일월화수목금토'[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${m}. ${d}.(${w})`
}

/** 사용 비율(%) 0 이상. 한도가 0이거나 값이 없으면 null */
export function percent(used, limit) {
  if (used == null || !Number.isFinite(used) || limit <= 0) return null
  return Math.max(0, (used / limit) * 100)
}

/** 비율 표시: 0이면 0%, 1% 미만은 소수 둘째 자리까지(0.01% 미만은 "0.01% 미만") */
export function percentLabel(p) {
  if (p === null) return ''
  if (p === 0) return '0%'
  if (p < 0.01) return '0.01% 미만'
  if (p < 1) return `${p.toFixed(2)}%`
  if (p < 10) return `${p.toFixed(1)}%`
  return `${Math.round(p)}%`
}

/** 비율 단계: 50% 미만 여유, 80% 미만 주의, 그 이상 위험 */
export function level(p) {
  if (p === null || p < 50) return 'ok'
  if (p < 80) return 'warn'
  return 'danger'
}

/** 바이트 → 읽기 쉬운 크기(1024 단위). 0.1 GB 같은 식 */
export function formatBytes(n) {
  if (n == null || !Number.isFinite(n)) return '-'
  if (n < 1024) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`
}

/** 숫자 → 1,234 */
export function formatCount(n) {
  if (n == null || !Number.isFinite(n)) return '-'
  return Math.round(n).toLocaleString()
}

/** 한도 숫자 → 만 단위로 떨어지면 "5만", "200만" */
export function formatLimit(n) {
  if (n >= 10_000 && n % 10_000 === 0) return `${(n / 10_000).toLocaleString()}만`
  return n.toLocaleString()
}

/** 한국 시간 "12월 15일 오후 5시" */
export function kstShort(ms) {
  const d = new Date(ms + 9 * 3600_000)
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  const hh = h === 0 ? 12 : h > 12 ? h - 12 : h
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${h < 12 ? '오전' : '오후'} ${hh}시${m ? ` ${m}분` : ''}`
}

/** cron 주기를 말로(지금 쓰는 모양만, 나머지는 그대로) */
export function scheduleLabel(cron) {
  const c = cron.trim()
  if (c === '* * * * *') return '1분마다'
  const every = /^\*\/(\d+) \* \* \* \*$/.exec(c)
  if (every) return `${every[1]}분마다`
  const hourly = /^(\d+) \* \* \* \*$/.exec(c)
  if (hourly) return hourly[1] === '0' ? '매시 정각' : `매시 ${hourly[1]}분`
  const daily = /^(\d+) (\d+) \* \* \*$/.exec(c)
  if (daily) return `매일 ${daily[2]}시${daily[1] === '0' ? '' : ` ${daily[1]}분`}`
  return c
}

/** 모은 지 2시간 넘으면 늦은 것(매시 정각에 모음) */
export function isStale(collectedAt, now = Date.now()) {
  return now - collectedAt > 2 * 3600_000
}
