// Firebase 사용량 모으기. expiryPush(매시 정각)가 알림을 보낸 뒤 부른다.
// Google Cloud Monitoring·Cloud Scheduler에서 숫자를 읽어 admin/usage 문서 하나에 저장하고,
// 앱 관리자 화면은 그 문서만 읽는다(앱은 Google Cloud에 직접 접속하지 않는다).
// firebase-admin은 부르는 쪽이 넘겨 준다(폴더마다 node_modules가 달라서).

export const PROJECT = 'nanacoupon'
export const BUCKET = 'nanacoupon.firebasestorage.app'
export const SCHEDULER_REGION = 'asia-northeast3'
const MON = `https://monitoring.googleapis.com/v3/projects/${PROJECT}/timeSeries`
const DAY = 86400_000

// ---------- 시간 계산 ----------

/** 그 시각의 미국 태평양 시간 오프셋(분, 예: -480). Firestore 하루 무료 한도는 태평양 자정에 초기화 */
function pacificOffsetMin(ms) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms))
  const g = (t) => Number(parts.find((p) => p.type === t).value)
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'))
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000)
}

/** 태평양 시간 기준 오늘 0시(ms)와 이번 달 1일 0시(ms), 날짜 문자열 */
export function pacificPeriods(now) {
  const off = pacificOffsetMin(now)
  const local = new Date(now + off * 60000)
  const y = local.getUTCFullYear()
  const m = local.getUTCMonth()
  const d = local.getUTCDate()
  // 자정 시각의 오프셋은 지금과 다를 수 있어서(서머타임 바뀌는 날) 자정 기준으로 한 번 더 맞춘다
  const startOf = (yy, mm, dd) => {
    const guess = Date.UTC(yy, mm, dd) - off * 60000
    return Date.UTC(yy, mm, dd) - pacificOffsetMin(guess) * 60000
  }
  const p2 = (n) => String(n).padStart(2, '0')
  return {
    dayStart: startOf(y, m, d),
    monthStart: startOf(y, m, 1),
    nextDayStart: startOf(y, m, d + 1),
    day: `${y}-${p2(m + 1)}-${p2(d)}`,
    month: `${y}-${p2(m + 1)}`,
  }
}

/** 한국 시간 날짜(YYYY-MM-DD)와 달(YYYY-MM) */
export function kstDay(ms) {
  const k = new Date(ms + 9 * 3600_000)
  const p2 = (n) => String(n).padStart(2, '0')
  return { day: `${k.getUTCFullYear()}-${p2(k.getUTCMonth() + 1)}-${p2(k.getUTCDate())}`, month: `${k.getUTCFullYear()}-${p2(k.getUTCMonth() + 1)}`, date: p2(k.getUTCDate()) }
}

const iso = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')

// ---------- Cloud Monitoring ----------

/**
 * 시계열 조회. start~end를 period(초) 단위로 묶어 groupBy별로 합친다.
 * 돌려주는 값: [{ labels: {...}, points: [{ end, value }] }] (points는 최근 것이 앞)
 */
async function series(gcp, { metric, extra = '', start, end, period, aligner, reducer = 'REDUCE_SUM', groupBy = [] }) {
  const q = new URLSearchParams({
    filter: `metric.type="${metric}"${extra}`,
    'interval.startTime': iso(start),
    'interval.endTime': iso(end),
    'aggregation.alignmentPeriod': `${Math.max(60, Math.round(period))}s`,
    'aggregation.perSeriesAligner': aligner,
    'aggregation.crossSeriesReducer': reducer,
  })
  for (const g of groupBy) q.append('aggregation.groupByFields', g)
  const out = []
  let token = ''
  do {
    if (token) q.set('pageToken', token)
    const j = await gcp(`${MON}?${q}`)
    for (const t of j.timeSeries ?? []) {
      const labels = { ...(t.metric?.labels ?? {}), ...(t.resource?.labels ?? {}) }
      const points = (t.points ?? []).map((p) => ({
        end: Date.parse(p.interval.endTime),
        value: Number(p.value.int64Value ?? p.value.doubleValue ?? 0),
      }))
      out.push({ labels, points })
    }
    token = j.nextPageToken ?? ''
  } while (token)
  return out
}

/** start~end 사이 합계(DELTA 지표). groupBy 없으면 숫자 하나 */
async function total(gcp, metric, start, end, extra = '') {
  const s = await series(gcp, { metric, extra, start, end, period: (end - start) / 1000, aligner: 'ALIGN_SUM' })
  return s.reduce((a, x) => a + x.points.reduce((b, p) => b + p.value, 0), 0)
}

/** 가장 최근 값(GAUGE 지표). 하루 한 번만 들어오는 지표가 있어 이틀 전부터 찾는다 */
async function latest(gcp, metric, now, extra = '', groupBy = []) {
  const s = await series(gcp, { metric, extra, start: now - 2 * DAY, end: now, period: 3600, aligner: 'ALIGN_MEAN', groupBy })
  return s.map((x) => {
    const p = x.points.reduce((a, b) => (b.end > a.end ? b : a), { end: 0, value: 0 })
    return { labels: x.labels, value: p.value, at: p.end }
  })
}

const BUCKET_FILTER = ` AND resource.labels.bucket_name="${BUCKET}"`

/** Cloud Storage 요청 종류. Class A(쓰기·목록)와 Class B(읽기)는 무료 한도가 따로 있고, 삭제는 무료 */
export function storageClass(method) {
  if (/^(Delete|Cancel)/i.test(method)) return 'free'
  if (/^(Get|Read)/i.test(method)) return 'B'
  return 'A'
}

/** Hosting(앱 파일): 저장 용량(옛 버전 포함), 오늘·이번 달 보낸 양, 옛 버전 보관 개수 설정 */
async function collectHosting(gcp, now) {
  const p = pacificPeriods(now)
  const [stored, today, month, cfg] = await Promise.all([
    latest(gcp, 'firebasehosting.googleapis.com/storage/total_bytes', now),
    total(gcp, 'firebasehosting.googleapis.com/network/sent_bytes_count', p.dayStart, now),
    total(gcp, 'firebasehosting.googleapis.com/network/sent_bytes_count', p.monthStart, now),
    gcp(`https://firebasehosting.googleapis.com/v1beta1/projects/${PROJECT}/sites/${PROJECT}/config`).catch(() => null),
  ])
  return {
    day: p.day, dayStart: p.dayStart, resetAt: p.nextDayStart, month: p.month,
    storedBytes: stored.length ? Math.max(...stored.map((x) => x.value)) : null,
    todaySentBytes: today,
    monthSentBytes: month,
    // 0이나 없음 = 제한 없음(전부 보관). 설정 못 읽으면 null
    maxVersions: cfg ? Number(cfg.maxVersions ?? 0) : null,
  }
}

/** 서버 함수 실행 시간(Cloud Run 기준 CPU·메모리 할당 시간, 이번 달) */
async function collectCompute(gcp, now) {
  const p = pacificPeriods(now)
  const [cpu, mem] = await Promise.all([
    total(gcp, 'run.googleapis.com/container/cpu/allocation_time', p.monthStart, now),
    total(gcp, 'run.googleapis.com/container/memory/allocation_time', p.monthStart, now),
  ])
  return { month: p.month, monthStart: p.monthStart, cpuSeconds: cpu, memGibSeconds: mem }
}

/** 함수 이미지 보관소(Artifact Registry) 크기 */
async function collectArtifacts(gcp) {
  const j = await gcp(`https://artifactregistry.googleapis.com/v1/projects/${PROJECT}/locations/${SCHEDULER_REGION}/repositories?pageSize=100`)
  const repos = (j.repositories ?? []).map((r) => ({ name: r.name.split('/').pop(), bytes: Number(r.sizeBytes ?? 0) }))
  return { bytes: repos.reduce((a, r) => a + r.bytes, 0), repos }
}

/** 함수 배포 때 쓰는 빌드 시간(Cloud Build, 이번 달). 분 단위 올림으로 요금을 매겨서 빌드마다 올림 */
async function collectBuild(gcp, now) {
  const p = pacificPeriods(now)
  let minutes = 0
  let count = 0
  let token = ''
  const q = new URLSearchParams({ pageSize: '100', filter: `create_time>="${iso(p.monthStart)}"` })
  do {
    if (token) q.set('pageToken', token)
    const j = await gcp(`https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/locations/${SCHEDULER_REGION}/builds?${q}`)
    for (const b of j.builds ?? []) {
      if (!b.startTime) continue
      const end = b.finishTime ? Date.parse(b.finishTime) : now
      minutes += Math.max(1, Math.ceil((end - Date.parse(b.startTime)) / 60000))
      count++
    }
    token = j.nextPageToken ?? ''
  } while (token)
  return { month: p.month, monthStart: p.monthStart, minutes, count }
}

/** 로그 저장량(Cloud Logging, 이번 달)과 그 밖의 저장소(함수 소스 버킷 등, 무료 한도 없는 지역) */
async function collectOther(gcp, now) {
  const [logs, buckets] = await Promise.all([
    latest(gcp, 'logging.googleapis.com/billing/monthly_bytes_ingested', now),
    latest(gcp, 'storage.googleapis.com/storage/v2/total_bytes', now, ` AND resource.labels.bucket_name!="${BUCKET}"`, ['resource.labels.bucket_name']),
  ])
  return {
    logBytes: logs.length ? Math.max(...logs.map((x) => x.value)) : null,
    otherBuckets: buckets.map((b) => ({ name: b.labels.bucket_name ?? '?', bytes: b.value })).filter((b) => b.bytes > 0),
    otherBytes: buckets.reduce((a, b) => a + b.value, 0),
  }
}

/** 청구 금액 조회(BigQuery): 이번 달 조회로 훑은 양(요금 매기는 양, 한 번 최소 10MB)과 저장량(결제 내보내기 표) */
async function collectBigQuery(gcp, now) {
  const p = pacificPeriods(now)
  const [scanned, stored] = await Promise.all([
    total(gcp, 'bigquery.googleapis.com/query/scanned_bytes_billed', p.monthStart, now),
    latest(gcp, 'bigquery.googleapis.com/storage/stored_bytes', now),
  ])
  return {
    month: p.month, monthStart: p.monthStart,
    scannedBytes: scanned,
    storedBytes: stored.length ? stored.reduce((a, x) => a + x.value, 0) : null,
  }
}

/** 이번 달 로그인한 사용자 수(인증) */
async function collectAuth(gcp, now) {
  const p = pacificPeriods(now)
  const mau = await total(gcp, 'identitytoolkit.googleapis.com/usage/monthly_new_signin_count', p.monthStart, now)
  return { month: p.month, monthStart: p.monthStart, monthlyUsers: mau }
}

/**
 * 각 서비스가 있는 곳(리전). 무료 한도·요금이 리전에 따라 달라서 화면에 보여 준다.
 * 하나가 실패해도 나머지는 저장(못 읽은 칸은 null). 전부 실패하면 오류.
 * 예약 작업·함수 이미지·빌드는 이 코드가 읽는 리전(SCHEDULER_REGION)이 곧 위치다.
 */
async function collectLocations(gcp) {
  const uniq = (a) => [...new Set(a.filter(Boolean).map((x) => String(x).toLowerCase()))].sort()
  const locOf = (name) => /\/locations\/([^/]+)\//.exec(name ?? '')?.[1]
  const jobs = {
    firestore: async () => {
      const j = await gcp(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)`)
      return String(j.locationId ?? '').toLowerCase() || null
    },
    storage: async () => {
      const j = await gcp(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(BUCKET)}?fields=location,locationType`)
      return { storage: String(j.location ?? '').toLowerCase() || null, storageType: j.locationType ?? null }
    },
    functions: async () => {
      const j = await gcp(`https://cloudfunctions.googleapis.com/v2/projects/${PROJECT}/locations/-/functions?pageSize=100`)
      return uniq((j.functions ?? []).map((f) => locOf(f.name)))
    },
    logging: async () => {
      const j = await gcp(`https://logging.googleapis.com/v2/projects/${PROJECT}/locations/-/buckets?pageSize=100`)
      return uniq((j.buckets ?? []).map((b) => locOf(b.name)))
    },
    bigquery: async () => {
      const j = await gcp(`https://bigquery.googleapis.com/bigquery/v2/projects/${PROJECT}/datasets?all=true&maxResults=100`)
      return uniq((j.datasets ?? []).map((d) => d.location))
    },
  }
  const keys = Object.keys(jobs)
  const got = await Promise.allSettled(keys.map((k) => jobs[k]()))
  if (got.every((g) => g.status === 'rejected')) throw got[0].reason
  const v = Object.fromEntries(keys.map((k, i) => [k, got[i].status === 'fulfilled' ? got[i].value : null]))
  return {
    firestore: v.firestore,
    storage: v.storage?.storage ?? null,
    storageType: v.storage?.storageType ?? null,
    functions: v.functions,
    logging: v.logging,
    bigquery: v.bigquery,
    scheduler: SCHEDULER_REGION,
    artifacts: SCHEDULER_REGION,
    build: SCHEDULER_REGION,
    failed: keys.filter((k, i) => got[i].status === 'rejected'),
  }
}

async function collectFirestore(gcp, now) {
  const p = pacificPeriods(now)
  const [reads, writes, deletes] = await Promise.all(
    ['document/read_count', 'document/write_count', 'document/delete_count'].map((m) => total(gcp, `firestore.googleapis.com/${m}`, p.dayStart, now)),
  )
  // 지난 7일(태평양 하루 단위)
  const week = await Promise.all(
    ['document/read_count', 'document/write_count', 'document/delete_count'].map((m) =>
      series(gcp, { metric: `firestore.googleapis.com/${m}`, start: p.dayStart - 7 * DAY, end: p.dayStart, period: 86400, aligner: 'ALIGN_SUM' }),
    ),
  )
  const days = []
  for (let i = 1; i <= 7; i++) {
    const end = p.dayStart - (i - 1) * DAY
    const pick = (s) => s.reduce((a, x) => a + (x.points.find((pt) => Math.abs(pt.end - end) < 2 * 3600_000)?.value ?? 0), 0)
    days.push({ day: pacificPeriods(end - 3600_000).day, reads: pick(week[0]), writes: pick(week[1]), deletes: pick(week[2]) })
  }
  const stored = await latest(gcp, 'firestore.googleapis.com/storage/data_and_index_storage_bytes', now)
  const sb = stored.reduce((a, x) => ({ value: a.value + x.value, at: Math.max(a.at, x.at) }), { value: 0, at: 0 })
  return {
    day: p.day, dayStart: p.dayStart, resetAt: p.nextDayStart,
    reads, writes, deletes, days,
    storedBytes: stored.length ? sb.value : null,
    storedAt: sb.at || null,
  }
}

async function collectStorage(gcp, now) {
  const p = pacificPeriods(now)
  const bytes = await latest(gcp, 'storage.googleapis.com/storage/v2/total_bytes', now, BUCKET_FILTER, ['metric.labels.type'])
  const count = await latest(gcp, 'storage.googleapis.com/storage/v2/total_count', now, BUCKET_FILTER, ['metric.labels.type'])
  const byType = (arr, t) => arr.find((x) => x.labels.type === t)?.value ?? 0
  const reqs = await series(gcp, {
    metric: 'storage.googleapis.com/api/request_count', extra: BUCKET_FILTER,
    start: p.monthStart, end: now, period: (now - p.monthStart) / 1000, aligner: 'ALIGN_SUM', groupBy: ['metric.labels.method'],
  })
  const ops = { A: 0, B: 0, free: 0 }
  const methods = {}
  for (const s of reqs) {
    const n = s.points.reduce((a, x) => a + x.value, 0)
    const m = s.labels.method ?? '?'
    methods[m] = (methods[m] ?? 0) + n
    ops[storageClass(m)] += n
  }
  const downloadBytes = await total(gcp, 'storage.googleapis.com/network/sent_bytes_count', p.monthStart, now, BUCKET_FILTER)
  return {
    month: p.month, monthStart: p.monthStart,
    liveBytes: bytes.length ? byType(bytes, 'live-object') : null,
    softDeletedBytes: bytes.length ? byType(bytes, 'soft-deleted-object') : null,
    bytesAt: bytes.reduce((a, x) => Math.max(a, x.at), 0) || null,
    objects: count.length ? byType(count, 'live-object') : null,
    classA: ops.A, classB: ops.B, methods, downloadBytes,
  }
}

async function collectFunctions(gcp, now) {
  const p = pacificPeriods(now)
  const by = async (start) => {
    const s = await series(gcp, {
      metric: 'cloudfunctions.googleapis.com/function/execution_count',
      start, end: now, period: (now - start) / 1000, aligner: 'ALIGN_SUM',
      groupBy: ['resource.labels.function_name', 'metric.labels.status'],
    })
    const fns = {}
    let calls = 0
    let errors = 0
    for (const x of s) {
      const n = x.points.reduce((a, b) => a + b.value, 0)
      const name = x.labels.function_name ?? '?'
      const f = (fns[name] ??= { calls: 0, errors: 0 })
      f.calls += n
      calls += n
      if (x.labels.status !== 'ok') {
        f.errors += n
        errors += n
      }
    }
    return { calls, errors, fns }
  }
  const [month, day] = await Promise.all([by(p.monthStart), by(now - DAY)])
  return { month: p.month, monthStart: p.monthStart, ...month, last24h: day }
}

/** Cloud Scheduler 예약 목록(무료 3개). Firebase가 만든 이름 firebase-schedule-<함수>-<지역>은 함수 이름만 */
async function collectScheduler(gcp) {
  const j = await gcp(`https://cloudscheduler.googleapis.com/v1/projects/${PROJECT}/locations/${SCHEDULER_REGION}/jobs?pageSize=100`)
  const jobs = (j.jobs ?? []).map((x) => {
    const id = x.name.split('/').pop()
    const m = /^firebase-schedule-(.+)-[a-z]+-[a-z]+\d+$/.exec(id)
    return {
      name: m ? m[1] : id,
      schedule: x.schedule ?? '',
      timeZone: x.timeZone ?? '',
      state: x.state ?? '',
      lastRunAt: x.lastAttemptTime ? Date.parse(x.lastAttemptTime) : null,
      nextRunAt: x.scheduleTime ? Date.parse(x.scheduleTime) : null,
      // 마지막 실행 결과: status.code가 있고 0이 아니면 실패
      failed: !!(x.status && x.status.code && x.status.code !== 0),
    }
  })
  return { jobs, count: jobs.length }
}

/** 실행 환경의 서비스 계정 토큰으로 Google API를 부르는 함수(Cloud Functions 안에서만 동작) */
export function metadataFetcher(fetchImpl = fetch) {
  let cached = { token: '', exp: 0 }
  return async (url, init) => {
    if (Date.now() > cached.exp) {
      const r = await fetchImpl('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } })
      if (!r.ok) throw new Error(`토큰 받기 실패 ${r.status}`)
      const j = await r.json()
      cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 }
    }
    return tokenFetch(fetchImpl, cached.token, url, init)
  }
}

/** 토큰을 직접 받아 부르는 함수(수동 실행용) */
export function tokenFetcher(token, fetchImpl = fetch) {
  return (url, init) => tokenFetch(fetchImpl, token, url, init)
}

/** init: { method, body(객체면 JSON으로 보냄) } — BigQuery 조회(POST)용. 없으면 GET */
async function tokenFetch(fetchImpl, token, url, init) {
  const headers = { Authorization: `Bearer ${token}` }
  const opts = { headers }
  if (init?.method) opts.method = init.method
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(init.body)
  }
  const r = await fetchImpl(url, opts)
  const body = await r.text()
  if (!r.ok) {
    let msg = body.slice(0, 200)
    try {
      msg = JSON.parse(body).error?.message ?? msg
    } catch {
      /* JSON 아님 */
    }
    throw new Error(`${r.status} ${msg}`)
  }
  return body ? JSON.parse(body) : {}
}

/**
 * 모두 모아 admin/usage에 저장. 한 부분이 실패해도 나머지는 저장하고 실패 내용은 errors에 남긴다.
 * 실패한 부분은 지난번 값을 그대로 두고 stale 표시만 한다.
 */
/** 한 시점 기준으로 모든 사용량 모으기(저장 안 함) */
async function gather(gcp, now, log) {
  const parts = {
    firestore: () => collectFirestore(gcp, now),
    storage: () => collectStorage(gcp, now),
    functions: () => collectFunctions(gcp, now),
    scheduler: () => collectScheduler(gcp),
    hosting: () => collectHosting(gcp, now),
    compute: () => collectCompute(gcp, now),
    artifacts: () => collectArtifacts(gcp),
    build: () => collectBuild(gcp, now),
    other: () => collectOther(gcp, now),
    auth: () => collectAuth(gcp, now),
    bigquery: () => collectBigQuery(gcp, now),
    locations: () => collectLocations(gcp),
  }
  const result = { collectedAt: now }
  const errors = {}
  await Promise.all(
    Object.entries(parts).map(async ([k, fn]) => {
      try {
        result[k] = { ...(await fn()), ok: true, at: now }
      } catch (e) {
        errors[k] = String(e?.message ?? e).slice(0, 300)
        log(`사용량 ${k} 실패:`, errors[k])
      }
    }),
  )
  result.errors = errors
  return result
}

// 값 없는 칸(undefined)이 있으면 Firestore가 저장을 거부해서 미리 뺀다
const clean = (x) => JSON.parse(JSON.stringify(x))

/** 지난 기록: admin/usage/history/{태평양 날짜}. 그날 끝 기준 값(final)을 하루 한 번 저장. 400일 보관 */
export const HISTORY_KEEP_DAYS = 400
/** 처음 배포 때 Cloud Monitoring에 남아 있는 지난 기록(약 6주)을 몇 날씩 나눠 채운다 */
export const BACKFILL_DAYS = 40
const BACKFILL_PER_RUN = 3

export async function collectUsage({ db, FieldValue, gcp, now = Date.now(), dry = false, log = console.log }) {
  const result = await gather(gcp, now, log)
  const errors = result.errors
  if (dry) return result
  const ref = db.doc('admin/usage')
  const prev = (await ref.get()).data() ?? {}
  const doc = { ...clean(result), updatedAt: FieldValue.serverTimestamp() }
  for (const k of Object.keys(errors)) {
    if (prev[k]) doc[k] = { ...prev[k], ok: false }
  }
  await ref.set(doc)
  log(`사용량 저장${Object.keys(errors).length ? ` (실패: ${Object.keys(errors).join(', ')})` : ''}`)
  await saveHistory({ db, gcp, now, log }).catch((e) => log('지난 기록 저장 실패:', e?.message ?? e))
  return result
}

/**
 * 하루가 끝나고 30분 뒤(몇 분 늦게 잡히는 숫자 기다림) 어제 하루 끝 기준 사용량을 저장한다.
 * 상태는 admin/usageHistory { days: [저장한 날짜…], finalDay, backfillFrom, backfillDone }.
 */
/** 그날 DB 읽기·쓰기가 없고 함수도 안 돈 날(서비스 시작 전) */
function isEmptyDay(r) {
  const fs = r.firestore
  return !!fs && (fs.reads ?? 0) === 0 && (fs.writes ?? 0) === 0 && (r.functions?.calls ?? 0) === 0
}

export async function saveHistory({ db, gcp, now = Date.now(), log = console.log }) {
  const stateRef = db.doc('admin/usageHistory')
  const state = (await stateRef.get()).data() ?? {}
  const p = pacificPeriods(now)
  const days = new Set(state.days ?? [])
  const todo = []
  // 어제(하루가 끝나고 30분 지났으면)
  const yEnd = p.dayStart
  const yDay = pacificPeriods(yEnd - 3600_000).day
  if (now >= yEnd + 30 * 60_000 && state.finalDay !== yDay) todo.push({ day: yDay, end: yEnd, kind: 'final' })
  // 처음 한 번: 그 전 날들 채우기(Cloud Monitoring 보관 기간 안)
  let backfillFrom = state.backfillFrom ?? yDay
  let backfillDone = state.backfillDone === true
  if (!backfillDone) {
    let end = pacificPeriods(Date.parse(backfillFrom + 'T12:00:00Z')).dayStart
    for (let i = 0; i < BACKFILL_PER_RUN; i++) {
      if (now - end > BACKFILL_DAYS * DAY) {
        backfillDone = true
        break
      }
      const day = pacificPeriods(end - 3600_000).day
      if (!days.has(day) && day !== yDay) todo.push({ day, end, kind: 'backfill' })
      backfillFrom = day
      end = pacificPeriods(end - 3600_000).dayStart
    }
  }
  for (const t of todo) {
    const r = await gather(gcp, t.end - 1000, log)
    // 채우다가 아무것도 안 쓴 날(앱을 만들기 전)이 나오면 거기서 멈춘다
    if (t.kind === 'backfill' && isEmptyDay(r)) {
      backfillDone = true
      log(`사용량 지난 기록 채우기 끝: ${t.day}는 쓴 게 없음`)
      break
    }
    await db.doc(`admin/usage/history/${t.day}`).set({ ...clean(r), day: t.day, final: true, savedAt: now, kind: t.kind })
    days.add(t.day)
    log(`사용량 지난 기록 저장: ${t.day}(${t.kind})`)
  }
  // 오래된 기록 지우기
  const keepFrom = pacificPeriods(now - HISTORY_KEEP_DAYS * DAY).day
  for (const d of [...days]) {
    if (d < keepFrom) {
      await db.doc(`admin/usage/history/${d}`).delete()
      days.delete(d)
    }
  }
  const next = {
    days: [...days].sort().reverse(),
    finalDay: todo.some((t) => t.kind === 'final') ? yDay : (state.finalDay ?? null),
    backfillFrom,
    backfillDone,
  }
  if (todo.length || JSON.stringify(next) !== JSON.stringify({ days: state.days ?? [], finalDay: state.finalDay ?? null, backfillFrom: state.backfillFrom, backfillDone: state.backfillDone === true }))
    await stateRef.set(next)
  return todo.map((t) => t.day)
}
