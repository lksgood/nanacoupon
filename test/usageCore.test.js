// functions/usage-core.js 시험. 유통기한 앱의 tests/usage-core.test.mjs를 옮긴 것이고, Firestore 대신 메모리 저장소를 쓴다.
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { memDb } from './memDb.js'
import { pacificPeriods, kstDay, storageClass, collectUsage, saveHistory, BACKFILL_DAYS, tokenFetcher, metadataFetcher } from '../functions/usage-core.js'

const db = memDb()
const FieldValue = { serverTimestamp: () => 'server-time' }
const quiet = () => {}

// ---------- 시간 ----------
test('태평양 하루 시작: 겨울(PST)은 한국 오후 5시', () => {
  const now = Date.parse('2026-12-15T05:00:00Z') // 한국 14시, 태평양 12/14 21시
  const p = pacificPeriods(now)
  assert.equal(p.day, '2026-12-14')
  assert.equal(new Date(p.dayStart).toISOString(), '2026-12-14T08:00:00.000Z')
  assert.equal(new Date(p.nextDayStart).toISOString(), '2026-12-15T08:00:00.000Z')
  assert.equal(new Date(p.monthStart).toISOString(), '2026-12-01T08:00:00.000Z')
})
test('태평양 하루 시작: 여름(PDT)은 한국 오후 4시', () => {
  const p = pacificPeriods(Date.parse('2026-07-10T12:00:00Z'))
  assert.equal(new Date(p.dayStart).toISOString(), '2026-07-10T07:00:00.000Z')
})
test('경계값: 자정 직전·정각·직후', () => {
  const mid = Date.parse('2026-12-15T08:00:00Z')
  assert.equal(pacificPeriods(mid - 1000).day, '2026-12-14')
  assert.equal(pacificPeriods(mid).day, '2026-12-15')
  assert.equal(pacificPeriods(mid + 1000).day, '2026-12-15')
  assert.equal(pacificPeriods(mid).dayStart, mid)
})
test('서머타임 바뀌는 날(2026-03-08, 11-01)', () => {
  const spring = pacificPeriods(Date.parse('2026-03-08T20:00:00Z'))
  assert.equal(new Date(spring.dayStart).toISOString(), '2026-03-08T08:00:00.000Z') // 0시는 아직 PST
  assert.equal(new Date(spring.nextDayStart).toISOString(), '2026-03-09T07:00:00.000Z') // 다음 0시는 PDT
  const fall = pacificPeriods(Date.parse('2026-11-01T20:00:00Z'))
  assert.equal(new Date(fall.dayStart).toISOString(), '2026-11-01T07:00:00.000Z')
  assert.equal(new Date(fall.nextDayStart).toISOString(), '2026-11-02T08:00:00.000Z')
})
test('월말·연말·윤년', () => {
  assert.equal(pacificPeriods(Date.parse('2027-01-01T07:59:59Z')).month, '2026-12')
  assert.equal(pacificPeriods(Date.parse('2027-01-01T08:00:00Z')).month, '2027-01')
  assert.equal(pacificPeriods(Date.parse('2028-02-29T20:00:00Z')).day, '2028-02-29')
  assert.equal(new Date(pacificPeriods(Date.parse('2028-03-01T09:00:00Z')).monthStart).toISOString(), '2028-03-01T08:00:00.000Z')
})
test('한국 날짜: 자정 전후', () => {
  assert.equal(kstDay(Date.parse('2026-12-15T14:59:59Z')).day, '2026-12-15')
  assert.equal(kstDay(Date.parse('2026-12-15T15:00:00Z')).day, '2026-12-16')
  assert.equal(kstDay(Date.parse('2026-12-31T15:00:00Z')).month, '2027-01')
})

test('스토리지 요청 종류', () => {
  assert.equal(storageClass('WriteObject'), 'A')
  assert.equal(storageClass('ListObjects'), 'A')
  assert.equal(storageClass('UpdateObjectMetadata'), 'A')
  assert.equal(storageClass('ReadObject'), 'B')
  assert.equal(storageClass('GetObjectMetadata'), 'B')
  assert.equal(storageClass('DeleteObject'), 'free')
})

// ---------- 가짜 Google API ----------
const NOW = Date.parse('2026-12-15T05:00:00Z')
function fakeGcp({ fail = [], empty = false } = {}) {
  const calls = []
  const fn = async (url) => {
    calls.push(url)
    const u = new URL(url)
    if (u.host.startsWith('cloudscheduler')) {
      if (fail.includes('scheduler')) throw new Error('403 Permission denied')
      return {
        jobs: [
          { name: 'projects/p/locations/asia-northeast3/jobs/firebase-schedule-expiryPush-asia-northeast3', schedule: '0 * * * *', timeZone: 'Asia/Seoul', state: 'ENABLED', lastAttemptTime: '2026-12-15T04:00:03Z', scheduleTime: '2026-12-15T05:00:03Z', status: {} },
          { name: 'projects/p/locations/asia-northeast3/jobs/firebase-schedule-storePurge-asia-northeast3', schedule: '* * * * *', timeZone: 'Asia/Seoul', state: 'PAUSED', status: { code: 13 } },
        ],
      }
    }
    if (u.host.startsWith('firestore.')) {
      if (fail.includes('locations')) throw new Error('403')
      return { name: 'projects/p/databases/(default)', locationId: 'asia-northeast3' }
    }
    if (u.host.startsWith('storage.')) {
      if (fail.includes('locstorage') || fail.includes('locations')) throw new Error('403')
      return { location: 'US-WEST1', locationType: 'region' }
    }
    if (u.host.startsWith('cloudfunctions')) {
      if (fail.includes('locations')) throw new Error('403')
      return { functions: [{ name: 'projects/p/locations/asia-northeast3/functions/expiryPush' }, { name: 'projects/p/locations/asia-northeast3/functions/storePurge' }] }
    }
    if (u.host.startsWith('logging')) {
      if (fail.includes('locations')) throw new Error('403')
      return { buckets: [{ name: 'projects/p/locations/global/buckets/_Default' }, { name: 'projects/p/locations/global/buckets/_Required' }] }
    }
    if (u.host.startsWith('bigquery')) {
      if (fail.includes('locations')) throw new Error('403')
      return { datasets: [{ id: 'p:billing_export', location: 'asia-northeast3' }] }
    }
    if (u.host.startsWith('firebasehosting')) {
      if (fail.includes('hostingcfg')) throw new Error('403')
      return fail.includes('hostingunset') ? {} : { maxVersions: '10' }
    }
    if (u.host.startsWith('artifactregistry')) return { repositories: [{ name: 'projects/p/locations/asia-northeast3/repositories/gcf-artifacts', sizeBytes: '106653229' }, { name: 'x/y', sizeBytes: '1000' }] }
    if (u.host.startsWith('cloudbuild')) {
      if (!u.searchParams.get('filter')?.startsWith('create_time>=')) throw new Error('no filter')
      // 두 쪽: 25초(→1분), 61초(→2분), 진행 중(시작만), 시작 안 함
      if (!u.searchParams.get('pageToken'))
        return { builds: [{ startTime: '2026-12-15T04:00:00Z', finishTime: '2026-12-15T04:00:25Z' }, { startTime: '2026-12-15T04:10:00Z', finishTime: '2026-12-15T04:11:01Z' }], nextPageToken: 'b2' }
      return { builds: [{ startTime: '2026-12-15T04:58:30Z' }, { createTime: '2026-12-15T04:59:00Z' }] }
    }
    const f = u.searchParams.get('filter')
    const m = /metric\.type="([^"]+)"/.exec(f)[1]
    if (fail.some((x) => m.includes(x))) throw new Error('500 backend')
    if (empty) return {}
    const end = Date.parse(u.searchParams.get('interval.endTime'))
    const start = Date.parse(u.searchParams.get('interval.startTime'))
    const period = Number(u.searchParams.get('aggregation.alignmentPeriod').replace('s', '')) * 1000
    const pts = []
    for (let t = end; t > start; t -= period) pts.push({ interval: { endTime: new Date(t).toISOString() }, value: { int64Value: '10' } })
    const groups = u.searchParams.getAll('aggregation.groupByFields')
    const ts = (labels, points) => ({ metric: { labels }, resource: { labels: {} }, points })
    if (m.endsWith('data_and_index_storage_bytes')) return { timeSeries: [ts({}, [{ interval: { endTime: new Date(end).toISOString() }, value: { doubleValue: 9496451 } }])] }
    if (m.endsWith('v2/total_bytes')) return { timeSeries: [ts({ type: 'live-object' }, [{ interval: { endTime: new Date(end).toISOString() }, value: { doubleValue: 19728137 } }]), ts({ type: 'soft-deleted-object' }, [{ interval: { endTime: new Date(end).toISOString() }, value: { doubleValue: 716176 } }])] }
    if (m.endsWith('v2/total_count')) return { timeSeries: [ts({ type: 'live-object' }, [{ interval: { endTime: new Date(end).toISOString() }, value: { doubleValue: 504 } }])] }
    if (groups.includes('metric.labels.method'))
      return { timeSeries: [ts({ method: 'WriteObject' }, [{ interval: { endTime: new Date(end).toISOString() }, value: { int64Value: '146' } }]), ts({ method: 'ReadObject' }, [{ interval: { endTime: new Date(end).toISOString() }, value: { int64Value: '1654' } }]), ts({ method: 'DeleteObject' }, [{ interval: { endTime: new Date(end).toISOString() }, value: { int64Value: '3' } }])] }
    if (groups.includes('resource.labels.function_name'))
      return {
        timeSeries: [
          { metric: { labels: { status: 'ok' } }, resource: { labels: { function_name: 'storePurge' } }, points: [{ interval: { endTime: new Date(end).toISOString() }, value: { int64Value: '8816' } }] },
          { metric: { labels: { status: 'error' } }, resource: { labels: { function_name: 'storePurge' } }, points: [{ interval: { endTime: new Date(end).toISOString() }, value: { int64Value: '2' } }] },
          { metric: { labels: { status: 'ok' } }, resource: { labels: { function_name: 'expiryPush' } }, points: [{ interval: { endTime: new Date(end).toISOString() }, value: { int64Value: '160' } }] },
        ],
      }
    // 페이지 나눔 확인: 읽기는 두 쪽으로
    if (m.endsWith('read_count') && !u.searchParams.get('pageToken') && period < 86400_000) return { timeSeries: [ts({ type: 'QUERY' }, pts)], nextPageToken: 'p2' }
    return { timeSeries: [ts({}, pts)] }
  }
  fn.calls = calls
  return fn
}

test('모으기(저장 안 함): 값 계산', async () => {
  const r = await collectUsage({ db: null, FieldValue, gcp: fakeGcp(), now: NOW, dry: true, log: quiet }).catch((e) => e)
  assert.deepEqual(r.errors, {})
  assert.equal(r.firestore.reads, 20) // 두 쪽 합
  assert.equal(r.firestore.writes, 10)
  assert.equal(r.firestore.days.length, 7)
  assert.equal(r.firestore.days[0].day, '2026-12-13')
  assert.equal(r.firestore.days[0].reads, 10)
  assert.equal(r.firestore.storedBytes, 9496451)
  assert.equal(r.storage.liveBytes, 19728137)
  assert.equal(r.storage.softDeletedBytes, 716176)
  assert.equal(r.storage.objects, 504)
  assert.equal(r.storage.classA, 146)
  assert.equal(r.storage.classB, 1654)
  assert.equal(r.functions.calls, 8978)
  assert.equal(r.functions.errors, 2)
  assert.equal(r.functions.fns.storePurge.errors, 2)
  assert.equal(r.scheduler.count, 2)
  assert.equal(r.scheduler.jobs[0].name, 'expiryPush')
  assert.equal(r.scheduler.jobs[1].failed, true)
  assert.equal(r.scheduler.jobs[1].lastRunAt, null)
  assert.equal(r.hosting.maxVersions, 10)
  assert.equal(r.hosting.storedBytes, 10)
  assert.equal(r.hosting.todaySentBytes, 10)
  assert.equal(r.artifacts.bytes, 106654229)
  assert.equal(r.build.count, 3)
  assert.equal(r.build.minutes, 1 + 2 + 2) // 진행 중 1분 30초 → 2분
  assert.equal(r.compute.cpuSeconds, 10)
  assert.equal(r.auth.monthlyUsers, 10)
  assert.equal(r.other.logBytes, 10)
  assert.equal(r.bigquery.scannedBytes > 0, true, 'BigQuery 훑은 양(이번 달 합)')
  assert.equal(r.bigquery.storedBytes, 10)
  const L = r.locations
  assert.equal(L.firestore, 'asia-northeast3')
  assert.equal(L.storage, 'us-west1', '리전은 소문자로')
  assert.equal(L.storageType, 'region')
  assert.deepEqual(L.functions, ['asia-northeast3'], '함수 여러 개여도 리전은 한 번')
  assert.deepEqual(L.logging, ['global'])
  assert.deepEqual(L.bigquery, ['asia-northeast3'])
  assert.equal(L.scheduler, 'asia-northeast3')
  assert.deepEqual(L.failed, [])
  const lp = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ fail: ['locstorage'] }), now: NOW, dry: true, log: quiet })
  assert.equal(lp.locations.storage, null, '사진 저장소만 실패하면 그 칸만 null')
  assert.equal(lp.locations.firestore, 'asia-northeast3')
  assert.deepEqual(lp.locations.failed, ['storage'])
  assert.ok(!lp.errors.locations)
  const lf = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ fail: ['locations'] }), now: NOW, dry: true, log: quiet })
  assert.ok(lf.errors.locations, '리전 전부 못 읽으면 errors에')
  assert.equal(lf.firestore.ok, true, '리전 실패가 다른 칸에 영향 없음')
})

test('BigQuery: 조회·표 없으면 0·null, 실패해도 나머지는 저장', async () => {
  const e = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ empty: true }), now: NOW, dry: true, log: quiet })
  assert.equal(e.bigquery.scannedBytes, 0)
  assert.equal(e.bigquery.storedBytes, null)
  const f = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ fail: ['bigquery'] }), now: NOW, dry: true, log: quiet })
  assert.ok(f.errors.bigquery)
  assert.equal(f.firestore.ok, true)
})

test('Hosting 설정: 안 정함=0(전부 보관), 못 읽음=null(나머지는 정상)', async () => {
  const a = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ fail: ['hostingunset'] }), now: NOW, dry: true, log: quiet })
  assert.equal(a.hosting.maxVersions, 0)
  const b = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ fail: ['hostingcfg'] }), now: NOW, dry: true, log: quiet })
  assert.equal(b.hosting.maxVersions, null)
  assert.equal(b.hosting.ok, true)
})

test('다른 버킷 필터는 사진 버킷을 뺀다', async () => {
  const g = fakeGcp()
  await collectUsage({ db: null, FieldValue, gcp: g, now: NOW, dry: true, log: quiet })
  const f = g.calls.map((c) => new URL(c).searchParams.get('filter') ?? '').find((x) => x.includes('bucket_name!='))
  assert.ok(f && f.includes('storage/v2/total_bytes') && f.includes('nanacoupon.firebasestorage.app'), f)
})

test('빈 응답(지표 없음)이면 0이나 null', async () => {
  const r = await collectUsage({ db: null, FieldValue, gcp: fakeGcp({ empty: true }), now: NOW, dry: true, log: quiet })
  assert.equal(r.firestore.reads, 0)
  assert.equal(r.firestore.storedBytes, null)
  assert.equal(r.storage.liveBytes, null)
  assert.equal(r.functions.calls, 0)
})

test('Google API 오류 메시지·토큰 실패', async () => {
  const f = tokenFetcher('t', async () => ({ ok: false, status: 403, text: async () => JSON.stringify({ error: { message: 'Permission denied' } }) }))
  await assert.rejects(f('https://x'), /403 Permission denied/)
  const g = tokenFetcher('t', async () => ({ ok: false, status: 502, text: async () => '<html>bad gateway' }))
  await assert.rejects(g('https://x'), /502 <html>/)
  const md = metadataFetcher(async () => ({ ok: false, status: 404 }))
  await assert.rejects(md('https://x'), /토큰 받기 실패 404/)
  let n = 0
  const md2 = metadataFetcher(async (url) => {
    if (url.includes('metadata')) {
      n++
      return { ok: true, json: async () => ({ access_token: 'a', expires_in: 3600 }) }
    }
    return { ok: true, text: async () => '{"x":1}' }
  })
  assert.deepEqual(await md2('https://y'), { x: 1 })
  await md2('https://y')
  assert.equal(n, 1) // 토큰은 한 번만 받는다
})

// ---------- 저장(에뮬레이터) ----------
test('모으기 저장 + 일부 실패하면 지난 값 유지', async () => {
  await db.doc('admin/usage').delete()
  const r1 = await collectUsage({ db, FieldValue, gcp: fakeGcp(), now: NOW, log: quiet })
  assert.deepEqual(r1.errors, {})
  let d = (await db.doc('admin/usage').get()).data()
  assert.equal(d.scheduler.ok, true)
  // 예약·DB 읽기 지표 실패
  await collectUsage({ db, FieldValue, gcp: fakeGcp({ fail: ['scheduler', 'read_count'] }), now: NOW + 3600_000, log: quiet })
  d = (await db.doc('admin/usage').get()).data()
  assert.equal(d.collectedAt, NOW + 3600_000)
  assert.ok(d.errors.scheduler.includes('403'))
  assert.ok(d.errors.firestore)
  assert.equal(d.scheduler.ok, false)
  assert.equal(d.scheduler.count, 2) // 지난 값
  assert.equal(d.firestore.ok, false)
  assert.equal(d.storage.ok, true)
  // 다시 성공하면 errors 비움
  await collectUsage({ db, FieldValue, gcp: fakeGcp(), now: NOW + 7200_000, log: quiet })
  d = (await db.doc('admin/usage').get()).data()
  assert.deepEqual(d.errors, {})
  assert.equal(d.scheduler.ok, true)
})

test('처음부터 실패한 부분은 저장 안 됨(빈칸)', async () => {
  await db.doc('admin/usage').delete()
  await collectUsage({ db, FieldValue, gcp: fakeGcp({ fail: ['scheduler'] }), now: NOW, log: quiet })
  const d = (await db.doc('admin/usage').get()).data()
  assert.equal(d.scheduler, undefined)
  assert.ok(d.firestore)
})

// ---------- 지난 기록 ----------
test('지난 기록: 어제 끝 기준 저장 + 처음엔 지난 날 나눠 채우기, 다 채우면 멈춤', async () => {
  await db.recursiveDelete(db.doc('admin/usage'))
  await db.doc('admin/usageHistory').delete()
  const now = Date.parse('2026-12-15T09:00:00Z') // 한국 18시, 태평양 12/15 01시 → 어제 = 12/14
  const r1 = await saveHistory({ db, gcp: fakeGcp(), now, log: quiet })
  assert.deepEqual(r1, ['2026-12-14', '2026-12-13', '2026-12-12', '2026-12-11'])
  const d14 = (await db.doc('admin/usage/history/2026-12-14').get()).data()
  assert.equal(d14.final, true)
  assert.equal(d14.firestore.day, '2026-12-14', '그날 하루 값')
  assert.equal(d14.collectedAt, Date.parse('2026-12-15T08:00:00Z') - 1000, '태평양 자정 1초 전 기준')
  // 같은 시간에 또 돌면 어제는 다시 안 하고 채우기만 이어감
  const r2 = await saveHistory({ db, gcp: fakeGcp(), now: now + 3600_000, log: quiet })
  assert.deepEqual(r2, ['2026-12-10', '2026-12-09', '2026-12-08'])
  // 끝까지
  let guard = 0
  while (!(await db.doc('admin/usageHistory').get()).get('backfillDone') && guard++ < 30) await saveHistory({ db, gcp: fakeGcp(), now: now + 7200_000, log: quiet })
  const st = (await db.doc('admin/usageHistory').get()).data()
  assert.equal(st.backfillDone, true)
  assert.ok(st.days.length >= BACKFILL_DAYS - 1 && st.days.length <= BACKFILL_DAYS + 1, `${st.days.length}일`)
  assert.equal(st.days[0], '2026-12-14', '최근 것부터')
  assert.deepEqual(await saveHistory({ db, gcp: fakeGcp(), now: now + 7200_000, log: quiet }), [], '할 일 없음')
})

test('지난 기록: 하루 끝나고 30분 전엔 어제를 아직 안 씀, 다음 날 자정 넘기면 새로', async () => {
  await db.recursiveDelete(db.doc('admin/usage'))
  await db.doc('admin/usageHistory').set({ days: [], backfillDone: true })
  const dayStart = Date.parse('2026-12-15T08:00:00Z') // 태평양 12/15 0시
  assert.deepEqual(await saveHistory({ db, gcp: fakeGcp(), now: dayStart + 10 * 60_000, log: quiet }), [])
  assert.deepEqual(await saveHistory({ db, gcp: fakeGcp(), now: dayStart + 31 * 60_000, log: quiet }), ['2026-12-14'])
  assert.deepEqual(await saveHistory({ db, gcp: fakeGcp(), now: dayStart + 5 * 3600_000, log: quiet }), [])
  assert.deepEqual(await saveHistory({ db, gcp: fakeGcp(), now: dayStart + 25 * 3600_000, log: quiet }), ['2026-12-15'])
})

test('지난 기록: 채우다가 아무것도 안 쓴 날(앱 만들기 전)이 나오면 멈춤', async () => {
  await db.recursiveDelete(db.doc('admin/usage'))
  await db.doc('admin/usageHistory').delete()
  const now = Date.parse('2026-12-15T09:00:00Z')
  const g = fakeGcp()
  const e = fakeGcp({ empty: true })
  // 태평양 12/12 이전은 빈 값
  const cut = Date.parse('2026-12-12T08:00:00Z')
  const gcp = (url, ...rest) => {
    const end = Date.parse(new URL(url).searchParams.get('interval.endTime') ?? '')
    return end <= cut ? e(url, ...rest) : g(url, ...rest)
  }
  let guard = 0
  while (!(await db.doc('admin/usageHistory').get()).get('backfillDone') && guard++ < 10) await saveHistory({ db, gcp, now, log: quiet })
  const st = (await db.doc('admin/usageHistory').get()).data()
  assert.deepEqual(st.days, ['2026-12-14', '2026-12-13', '2026-12-12'])
  assert.equal(st.backfillDone, true)
})

test('지난 기록: 400일 지난 건 지움', async () => {
  await db.recursiveDelete(db.doc('admin/usage'))
  await db.doc('admin/usage/history/2025-01-01').set({ day: '2025-01-01' })
  await db.doc('admin/usageHistory').set({ days: ['2025-01-01'], backfillDone: true, finalDay: '2026-12-14' })
  await saveHistory({ db, gcp: fakeGcp(), now: Date.parse('2026-12-15T09:00:00Z'), log: quiet })
  assert.equal((await db.doc('admin/usage/history/2025-01-01').get()).exists, false)
  assert.deepEqual((await db.doc('admin/usageHistory').get()).get('days'), [])
})

test('지난 기록: 매시 모으기가 같이 부름(실패해도 지금 값 저장은 됨)', async () => {
  await db.recursiveDelete(db.doc('admin/usage'))
  await db.doc('admin/usageHistory').set({ days: [], backfillDone: true })
  await collectUsage({ db, FieldValue, gcp: fakeGcp(), now: Date.parse('2026-12-15T09:00:00Z'), log: quiet })
  assert.ok((await db.doc('admin/usage/history/2026-12-14').get()).exists)
  assert.ok((await db.doc('admin/usage').get()).exists)
})

test('평소 한 시간에 읽기 2건, 쓰기 1건만 쓴다', async () => {
  const at = Date.parse('2026-12-15T20:00:00Z')
  await collectUsage({ db, FieldValue, gcp: fakeGcp(), now: at, log: quiet })
  while (!(await db.doc('admin/usageHistory').get()).get('backfillDone')) await saveHistory({ db, gcp: fakeGcp(), now: at, log: quiet })
  Object.assign(db.count, { reads: 0, writes: 0, deletes: 0 })
  await collectUsage({ db, FieldValue, gcp: fakeGcp(), now: at + 3600_000, log: quiet })
  assert.deepEqual(db.count, { reads: 2, writes: 1, deletes: 0 })
})
