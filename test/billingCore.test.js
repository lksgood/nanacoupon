// functions/billing-core.js 시험. 유통기한 앱의 tests/billing-core.test.mjs를 옮긴 것이고, Firestore 대신 메모리 저장소를 쓴다.
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { memDb } from './memDb.js'
import { invoiceMonths, shouldRun, findExportTable, buildQuery, runQuery, summarize, collectBilling, KEEP_MONTHS, RUN_HOUR_KST } from '../functions/billing-core.js'
import { tokenFetcher } from '../functions/usage-core.js'

const db = memDb()
const FieldValue = { serverTimestamp: () => 'server-time' }
const quiet = () => {}
const KST = (s) => Date.parse(s + '+09:00')

// ---------- 청구 달 ----------
test('청구 달: 보통 날', () => {
  assert.deepEqual(invoiceMonths(KST('2026-12-16T19:00:00')), { current: '202612', previous: '202611' })
})
test('청구 달 경계: 1월이면 지난달은 작년 12월', () => {
  assert.deepEqual(invoiceMonths(KST('2027-01-15T12:00:00')), { current: '202701', previous: '202612' })
})
test('청구 달 경계: 한국 12/1 오전은 태평양으로 아직 11월', () => {
  assert.deepEqual(invoiceMonths(KST('2026-12-01T16:59:00')), { current: '202611', previous: '202610' })
  assert.deepEqual(invoiceMonths(KST('2026-12-01T17:00:00')), { current: '202612', previous: '202611' })
})

// ---------- 언제 조회하나 ----------
test('조회 시점: 처음·표 없음은 바로, 7시 전 안 함, 7시 정각부터, 같은 날 두 번 안 함, 강제', () => {
  const at = (h, day = '2026-12-16') => KST(`${day}T${String(h).padStart(2, '0')}:00:00`)
  assert.equal(shouldRun(null, at(3)), true, '처음')
  assert.equal(shouldRun({ status: 'noExport', checkedDay: '2026-12-16' }, at(3)), true, '표 없음은 매시')
  assert.equal(shouldRun({ status: 'empty', checkedDay: '2026-12-16' }, at(3)), true, '표는 있고 줄이 없으면 매시')
  const ok = { status: 'ok', checkedDay: '2026-12-15' }
  assert.equal(shouldRun(ok, at(RUN_HOUR_KST - 1)), false, '7시 직전')
  assert.equal(shouldRun(ok, at(RUN_HOUR_KST)), true, '7시 정각')
  assert.equal(shouldRun({ status: 'ok', checkedDay: '2026-12-16' }, at(8)), false, '같은 날')
  assert.equal(shouldRun({ status: 'ok', checkedDay: '2026-12-16' }, at(8, '2026-12-17')), true, '다음 날')
  assert.equal(shouldRun({ status: 'error', checkedDay: '2026-12-16' }, at(9)), false, '실패도 다음 날 다시')
  assert.equal(shouldRun({ status: 'ok', checkedDay: '2026-12-16' }, at(9), true), true, '강제')
  assert.equal(shouldRun({ status: 'ok', checkedDay: '2026-12-16' }, at(23)), false, '자정 직전')
  assert.equal(shouldRun({ status: 'ok', checkedDay: '2026-12-16' }, at(0, '2026-12-17')), false, '자정 직후(7시 전)')
})

// ---------- 가짜 BigQuery ----------
function fakeBq({ datasets = [], tables = {}, rows = [], pending = 0, pageSize = 0, failQuery } = {}) {
  const calls = []
  const fields = ['m', 'd', 'service', 'sku', 'unit', 'amount', 'cost', 'credits', 'currency', 'exported'].map((name) => ({ name }))
  const toRow = (r) => ({ f: fields.map((f) => ({ v: r[f.name] == null ? null : String(r[f.name]) })) })
  const page = (start) => {
    const n = pageSize || rows.length
    const slice = rows.slice(start, start + n)
    const next = start + n < rows.length ? String(start + n) : undefined
    return { rows: slice.map(toRow), pageToken: next }
  }
  let waits = pending
  const gcp = async (url, init) => {
    calls.push({ url, init })
    const u = new URL(url)
    if (u.pathname.endsWith('/datasets')) return { datasets: datasets.map((d) => ({ datasetReference: { datasetId: d.id }, location: d.location })) }
    const tm = /\/datasets\/([^/]+)\/tables$/.exec(u.pathname)
    if (tm) {
      const list = tables[decodeURIComponent(tm[1])] ?? []
      const tok = Number(u.searchParams.get('pageToken') ?? 0)
      // 표 목록은 한 쪽에 2개씩(쪽 넘기기 시험)
      return { tables: list.slice(tok, tok + 2).map((t) => ({ tableReference: { tableId: t } })), nextPageToken: tok + 2 < list.length ? String(tok + 2) : undefined }
    }
    if (u.pathname.endsWith('/queries') && init?.method === 'POST') {
      if (failQuery) throw new Error(failQuery)
      if (waits > 0) return { jobComplete: false, jobReference: { jobId: 'j1', location: 'asia-northeast3' } }
      return { jobComplete: true, jobReference: { jobId: 'j1', location: 'asia-northeast3' }, schema: { fields }, totalBytesProcessed: '1234', ...page(0) }
    }
    if (/\/queries\/j1$/.test(u.pathname)) {
      if (waits > 0) {
        waits--
        if (waits > 0) return { jobComplete: false, jobReference: { jobId: 'j1' } }
      }
      const start = Number(u.searchParams.get('pageToken') ?? 0)
      return { jobComplete: true, jobReference: { jobId: 'j1' }, schema: { fields }, totalBytesProcessed: '1234', ...page(start) }
    }
    throw new Error('404 Not found: ' + url)
  }
  return { gcp, calls }
}

const STD = 'gcp_billing_export_v1_AAAAAA_BBBBBB_CCCCCC'
const SAMPLE = [
  { m: '202612', d: '2026-12-10', service: 'Cloud Run Functions', sku: 'Cloud Run functions CPU (Request-based billing) in asia-northeast3', unit: 'second', amount: 2000.1, cost: 90.2, credits: -90.2, currency: 'KRW', rate: '1471.5', exported: 1765900000000 },
  { m: '202612', d: '2026-12-11', service: 'Cloud Run Functions', sku: 'Cloud Run functions CPU (Request-based billing) in asia-northeast3', unit: 'second', amount: 1108.19, cost: 50.12, credits: -50.12, currency: 'KRW', exported: 1765990000000 },
  { m: '202612', d: '2026-12-11', service: 'Cloud Run Functions', sku: 'Cloud Run functions Memory (Request-based billing) in asia-northeast3', unit: 'gibibyte second', amount: 587.93, cost: 3, credits: -3, currency: 'KRW', exported: 1765990000000 },
  { m: '202612', d: '2026-12-11', service: 'App Engine', sku: 'Cloud Firestore Read Ops Seoul', unit: 'count', amount: 108476, cost: 0, credits: null, currency: 'KRW', exported: 1765990000000 },
  { m: '202611', d: '2026-11-30', service: 'Cloud Storage', sku: 'Download APAC', unit: 'gibibyte', amount: 0.08, cost: 0, credits: 0, currency: 'KRW', exported: 1764500000000 },
]

// ---------- 표 찾기 ----------
test('표 찾기: 데이터 세트 없음 → null', async () => {
  assert.equal(await findExportTable(fakeBq().gcp), null)
})
test('표 찾기: 상세 표(resource_v1)·다른 표만 있으면 null', async () => {
  const { gcp } = fakeBq({ datasets: [{ id: 'a', location: 'US' }], tables: { a: ['x', 'gcp_billing_export_resource_v1_AAAAAA_BBBBBB_CCCCCC', 'cloud_pricing_export'] } })
  assert.equal(await findExportTable(gcp), null)
})
test('표 찾기: 두 번째 데이터 세트, 두 번째 쪽에 있어도 찾음', async () => {
  const { gcp } = fakeBq({ datasets: [{ id: 'other', location: 'US' }, { id: 'billing', location: 'asia-northeast3' }], tables: { other: ['t1'], billing: ['a', 'b', 'c', STD] } })
  assert.deepEqual(await findExportTable(gcp), { dataset: 'billing', table: STD, location: 'asia-northeast3' })
})

// ---------- 조회 ----------
test('조회문: 표 이름·달 조건·묶음', () => {
  const q = buildQuery({ dataset: 'billing', table: STD })
  assert.match(q, /`nanacoupon\.billing\.gcp_billing_export_v1_AAAAAA_BBBBBB_CCCCCC`/)
  assert.match(q, /invoice\.month IN UNNEST\(@months\)/)
  assert.match(q, /UNNEST\(credits\)/)
})
test('조회: 바로 끝남 + POST 본문(달 두 개, 위치)', async () => {
  const { gcp, calls } = fakeBq({ rows: SAMPLE })
  const r = await runQuery(gcp, { dataset: 'b', table: STD, location: 'asia-northeast3' }, ['202612', '202611'])
  assert.equal(r.rows.length, 5)
  assert.equal(r.bytes, 1234)
  const post = calls.find((c) => c.init?.method === 'POST')
  assert.equal(post.init.body.location, 'asia-northeast3')
  assert.deepEqual(post.init.body.queryParameters[0].parameterValue.arrayValues.map((v) => v.value), ['202612', '202611'])
})
test('조회: 안 끝났으면 기다렸다 받음 + 여러 쪽', async () => {
  const { gcp } = fakeBq({ rows: SAMPLE, pending: 2, pageSize: 2 })
  const r = await runQuery(gcp, { dataset: 'b', table: STD, location: 'US' }, ['202612'])
  assert.equal(r.rows.length, 5)
  assert.equal(r.rows[4].sku, 'Download APAC')
})
test('조회: 끝내 안 끝나면 오류', async () => {
  const { gcp } = fakeBq({ rows: SAMPLE, pending: 100 })
  await assert.rejects(runQuery(gcp, { dataset: 'b', table: STD, location: 'US' }, ['202612']), /끝나지 않았어요/)
})

// ---------- 요약 ----------
test('요약: 달별 합계·실제 금액·항목·날짜', () => {
  const rows = SAMPLE.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? null : String(v)])))
  const s = summarize(rows)
  assert.deepEqual(Object.keys(s).sort(), ['2026-11', '2026-12'])
  const d = s['2026-12']
  assert.equal(d.cost, 143.32)
  assert.equal(d.credits, -143.32)
  assert.equal(d.net, 0)
  assert.equal(d.currency, 'KRW')
  assert.equal(d.exportedAt, 1765990000000)
  assert.equal(d.skus.length, 3, '같은 항목은 날짜 합쳐 하나')
  assert.equal(d.skus[0].sku, 'Cloud Run functions CPU (Request-based billing) in asia-northeast3', '비싼 것부터')
  assert.equal(d.skus[0].amount, 3108.29)
  assert.equal(d.skus[0].cost, 140.32)
  assert.equal(d.skus[2].credits, 0, '할인 없음(null)은 0')
  assert.deepEqual(d.days.map((x) => x.day), ['2026-12-11', '2026-12-10'], '최근 날 먼저')
  assert.equal(d.days[0].cost, 53.12)
})
test('요약: 환율은 그 달 값, 없으면 안 넣음', () => {
  const r = summarize(SAMPLE)
  assert.equal(r['2026-12'].rate, 1471.5)
  assert.equal(r['2026-11'].rate, undefined)
  assert.match(buildQuery({ dataset: 'b', table: STD }), /currency_conversion_rate/)
})
test('요약: 비어 있으면 빈 객체, 할인 넘친 반올림도 숫자', () => {
  assert.deepEqual(summarize([]), {})
  const s = summarize([{ m: '202612', d: '2026-12-01', service: 'X', sku: 'Y', unit: 'count', amount: '1', cost: '0.1', credits: '-0.2', currency: 'KRW', exported: '1' }])
  assert.equal(s['2026-12'].net, -0.1)
})

test('POST: 본문은 JSON, 머리에 Content-Type', async () => {
  let seen
  const f = tokenFetcher('tok', async (url, opts) => {
    seen = opts
    return { ok: true, text: async () => '{"a":1}' }
  })
  assert.deepEqual(await f('https://x', { method: 'POST', body: { q: 1 } }), { a: 1 })
  assert.equal(seen.method, 'POST')
  assert.equal(seen.body, '{"q":1}')
  assert.equal(seen.headers['Content-Type'], 'application/json')
  assert.equal(seen.headers.Authorization, 'Bearer tok')
  await f('https://x')
  assert.equal(seen.method, undefined, 'GET은 그대로')
  assert.equal(seen.body, undefined)
})

// ---------- 저장(에뮬레이터) ----------
const now = KST('2026-12-16T19:00:00')

test('저장: 표 없음 → noExport, 매시 다시 찾기', async () => {
  await db.doc('admin/billing').delete()
  const r = await collectBilling({ db, FieldValue, gcp: fakeBq().gcp, now, log: quiet })
  assert.equal(r.status, 'noExport')
  const s = (await db.doc('admin/billing').get()).data()
  assert.equal(s.status, 'noExport')
  assert.ok(s.updatedAt)
  assert.equal(shouldRun(s, now + 3600_000), true)
})

test('저장: 표 생기면 조회·저장, 같은 날 다시는 안 함(조회 0번)', async () => {
  const bq = fakeBq({ datasets: [{ id: 'billing', location: 'US' }], tables: { billing: [STD] }, rows: SAMPLE })
  const r = await collectBilling({ db, FieldValue, gcp: bq.gcp, now, log: quiet })
  assert.equal(r.status, 'ok')
  const s = (await db.doc('admin/billing').get()).data()
  assert.equal(s.months['2026-12'].net, 0)
  assert.equal(s.months['2026-12'].cost, 143.32)
  assert.equal(s.table.table, STD)
  assert.equal(s.checkedDay, '2026-12-16')
  const before = bq.calls.length
  const again = await collectBilling({ db, FieldValue, gcp: bq.gcp, now: now + 3600_000, log: quiet })
  assert.equal(again.skipped, true)
  assert.equal(bq.calls.length, before, '같은 날 다시 부르지 않음')
})

test('저장: 다음 날은 찾은 표 그대로 써서 표 목록 안 부름', async () => {
  const bq = fakeBq({ rows: SAMPLE }) // 데이터 세트 목록이 비어 있어도 저장된 표로 조회
  const r = await collectBilling({ db, FieldValue, gcp: bq.gcp, now: now + 86400_000, log: quiet })
  assert.equal(r.status, 'ok')
  assert.ok(!bq.calls.some((c) => c.url.endsWith('/datasets?all=true&maxResults=1000')))
})

test('저장: 조회 실패해도 지난 금액 남김, 표가 없어졌으면(Not found) 표 다시 찾게', async () => {
  const r = await collectBilling({ db, FieldValue, gcp: fakeBq({ failQuery: '404 Not found: Table x' }).gcp, now: now + 2 * 86400_000, log: quiet })
  assert.equal(r.status, 'error')
  const s = (await db.doc('admin/billing').get()).data()
  assert.equal(s.months['2026-12'].cost, 143.32, '지난 값 유지')
  assert.equal(s.table, null)
  assert.match(s.error, /Not found/)
  const r2 = await collectBilling({ db, FieldValue, gcp: fakeBq({ failQuery: '403 Access Denied' }).gcp, now: now + 3 * 86400_000, force: true, log: quiet })
  assert.equal(r2.status, 'noExport', '표를 다시 찾다가 없으면 표 없음으로(조회 안 함)')
})

test('저장: 권한 오류면 표는 그대로 둠', async () => {
  await db.doc('admin/billing').set({ status: 'ok', checkedDay: '2026-12-01', table: { dataset: 'b', table: STD, location: 'US' }, months: {} })
  await collectBilling({ db, FieldValue, gcp: fakeBq({ failQuery: '403 Access Denied' }).gcp, now, log: quiet })
  const s = (await db.doc('admin/billing').get()).data()
  assert.equal(s.table.table, STD)
})

test(`저장: ${KEEP_MONTHS}달 넘는 옛 달은 지움`, async () => {
  const months = {}
  for (let i = 0; i < 15; i++) {
    const d = new Date(Date.UTC(2025, 8 + i, 1))
    const m = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    months[m] = { month: m, cost: i, credits: 0, net: i, currency: 'KRW', skus: [], days: [], exportedAt: 0 }
  }
  await db.doc('admin/billing').set({ status: 'ok', checkedDay: '2026-12-01', table: { dataset: 'b', table: STD, location: 'US' }, months })
  await collectBilling({ db, FieldValue, gcp: fakeBq({ rows: SAMPLE }).gcp, now, log: quiet })
  const s = (await db.doc('admin/billing').get()).data()
  const keys = Object.keys(s.months).sort()
  assert.equal(keys.length, KEEP_MONTHS)
  assert.equal(keys.at(-1), '2026-12')
  assert.equal(s.months['2026-12'].cost, 143.32, '이번 달은 새 값으로')
})

test('저장: 표는 있는데 줄이 없으면 empty, 매시 다시 확인하다 데이터 오면 ok', async () => {
  await db.doc('admin/billing').delete()
  const t0 = now + 10 * 86400_000
  const bq0 = fakeBq({ datasets: [{ id: 'billing', location: 'US' }], tables: { billing: [STD] }, rows: [] })
  const r = await collectBilling({ db, FieldValue, gcp: bq0.gcp, now: t0, log: quiet })
  assert.equal(r.status, 'empty')
  const s = (await db.doc('admin/billing').get()).data()
  assert.equal(s.status, 'empty')
  assert.equal(s.table.table, STD)
  assert.deepEqual(s.months, {})
  const bq1 = fakeBq({ rows: [] }) // 한 시간 뒤에도 같은 날이지만 다시 확인(표 목록은 안 부름)
  const r1 = await collectBilling({ db, FieldValue, gcp: bq1.gcp, now: t0 + 3600_000, log: quiet })
  assert.equal(r1.status, 'empty')
  assert.ok(!bq1.calls.some((c) => c.url.endsWith('/datasets?all=true&maxResults=1000')))
  const r2 = await collectBilling({ db, FieldValue, gcp: fakeBq({ rows: SAMPLE }).gcp, now: t0 + 2 * 3600_000, log: quiet })
  assert.equal(r2.status, 'ok')
  assert.equal(shouldRun((await db.doc('admin/billing').get()).data(), t0 + 3 * 3600_000), false, 'ok가 되면 하루 한 번으로')
})

test('dry: 저장 안 함', async () => {
  await db.doc('admin/billing').delete()
  const r = await collectBilling({ db, FieldValue, gcp: fakeBq().gcp, now, dry: true, log: quiet })
  assert.equal(r.status, 'noExport')
  assert.equal((await db.doc('admin/billing').get()).exists, false)
})
