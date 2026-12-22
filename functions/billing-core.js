// 구글 청구 금액 모으기(앱 관리자 "사용량" 탭 맨 위).
// 결제 계정의 "BigQuery로 결제 내보내기(표준 사용량 비용)"가 쌓는 표를 하루 한 번 조회해서
// 항목(SKU)별 사용량·사용 금액·무료/할인으로 빠진 금액·실제 금액을 admin/billing 문서 하나에 저장한다.
// expiryPush(매시 정각)가 부르지만 실제 조회는 한국 시간 하루 한 번(7시 이후 첫 실행)만 한다.
// 내보내기 표가 아직 없으면(콘솔에서 안 켰거나 첫 데이터 전) 표 찾기만 매시 다시 한다(조회 비용 없음).
// BigQuery 조회는 훑은 양으로 세고 한 번에 최소 10MB라 하루 한 번이면 한 달 약 0.3GB(무료 1TB).

import { PROJECT } from './usage-core.js'

const BQ = `https://bigquery.googleapis.com/bigquery/v2/projects/${PROJECT}`
/** 표준 사용량 비용 표 이름(gcp_billing_export_v1_결제계정ID). 상세 표(resource_v1)는 안 씀 */
const TABLE_RE = /^gcp_billing_export_v1_[0-9A-F_]+$/i
/** 하루 조회 시각(한국 시간 이 시 이후 첫 정각 실행) */
export const RUN_HOUR_KST = 7
/** 보관할 달 수(이번 달 포함) */
export const KEEP_MONTHS = 13

const kst = (ms) => {
  const d = new Date(ms + 9 * 3600_000)
  const p2 = (n) => String(n).padStart(2, '0')
  return { day: `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`, hour: d.getUTCHours() }
}

/** 청구 달(invoice.month, 태평양 시간 기준 YYYYMM): 이번 달과 지난달 */
export function invoiceMonths(now) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).formatToParts(new Date(now))
  const y = Number(parts.find((p) => p.type === 'year').value)
  const m = Number(parts.find((p) => p.type === 'month').value)
  const p2 = (n) => String(n).padStart(2, '0')
  const prev = m === 1 ? `${y - 1}${p2(12)}` : `${y}${p2(m - 1)}`
  return { current: `${y}${p2(m)}`, previous: prev }
}

/** 이번 실행에서 조회할지. state = 지난번 admin/billing */
export function shouldRun(state, now, force = false) {
  if (force) return true
  const k = kst(now)
  if (!state || !state.status) return true // 처음
  if (state.status === 'noExport') return true // 표 찾기만(조회 비용 없음)
  if (state.status === 'empty') return true // 표는 있는데 아직 데이터 줄이 없음: 매시 다시 확인(빈 표 조회는 거의 무료)
  if (k.hour < RUN_HOUR_KST) return false
  return state.checkedDay !== k.day
}

/** 프로젝트 안 데이터 세트에서 결제 내보내기 표 찾기. 없으면 null */
export async function findExportTable(gcp) {
  const ds = await gcp(`${BQ}/datasets?all=true&maxResults=1000`)
  for (const d of ds.datasets ?? []) {
    const id = d.datasetReference.datasetId
    let token = ''
    do {
      const t = await gcp(`${BQ}/datasets/${encodeURIComponent(id)}/tables?maxResults=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`)
      const hit = (t.tables ?? []).find((x) => TABLE_RE.test(x.tableReference.tableId))
      if (hit) return { dataset: id, table: hit.tableReference.tableId, location: d.location ?? 'US' }
      token = t.nextPageToken ?? ''
    } while (token)
  }
  return null
}

/** 조회문. 달·하루(태평양)·항목별로 묶는다. 세금·반올림 같은 줄도 cost_type으로 함께 묶임 */
export function buildQuery(t) {
  return `SELECT
  invoice.month AS m,
  CAST(DATE(usage_start_time, 'America/Los_Angeles') AS STRING) AS d,
  service.description AS service,
  sku.description AS sku,
  usage.pricing_unit AS unit,
  SUM(usage.amount_in_pricing_units) AS amount,
  SUM(cost) AS cost,
  SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) AS c), 0)) AS credits,
  ANY_VALUE(currency) AS currency,
  MAX(currency_conversion_rate) AS rate,
  UNIX_MILLIS(MAX(export_time)) AS exported
FROM \`${PROJECT}.${t.dataset}.${t.table}\`
WHERE invoice.month IN UNNEST(@months)
GROUP BY m, d, service, sku, unit`
}

const num = (v) => (v == null ? 0 : Number(v))

/** BigQuery 조회(끝날 때까지 기다리고 여러 쪽이면 다 받음). 돌려주는 값: 줄 배열(이름 → 값) */
export async function runQuery(gcp, t, months) {
  const body = {
    query: buildQuery(t),
    useLegacySql: false,
    location: t.location,
    timeoutMs: 30000,
    maxResults: 5000,
    parameterMode: 'NAMED',
    queryParameters: [{ name: 'months', parameterType: { type: 'ARRAY', arrayType: { type: 'STRING' } }, parameterValue: { arrayValues: months.map((value) => ({ value })) } }],
  }
  let r = await gcp(`${BQ}/queries`, { method: 'POST', body })
  const jobId = r.jobReference?.jobId
  const loc = encodeURIComponent(r.jobReference?.location ?? t.location)
  for (let i = 0; !r.jobComplete && i < 6; i++) r = await gcp(`${BQ}/queries/${jobId}?location=${loc}&timeoutMs=20000&maxResults=5000`)
  if (!r.jobComplete) throw new Error('BigQuery 조회가 끝나지 않았어요')
  const fields = r.schema.fields.map((f) => f.name)
  const rows = []
  const take = (page) => {
    for (const row of page.rows ?? []) rows.push(Object.fromEntries(row.f.map((c, i) => [fields[i], c.v])))
  }
  take(r)
  let token = r.pageToken
  while (token) {
    const p = await gcp(`${BQ}/queries/${jobId}?location=${loc}&maxResults=5000&pageToken=${encodeURIComponent(token)}`)
    take(p)
    token = p.pageToken
  }
  return { rows, bytes: num(r.totalBytesProcessed) }
}

const round2 = (n) => Math.round(n * 100) / 100

/** 줄 → 달별 요약 { 'YYYY-MM': { cost, credits, net, currency, skus, days, exportedAt } } */
export function summarize(rows) {
  const out = {}
  for (const r of rows) {
    const m = `${String(r.m).slice(0, 4)}-${String(r.m).slice(4, 6)}`
    const mo = (out[m] ??= { month: m, cost: 0, credits: 0, net: 0, currency: r.currency ?? 'KRW', skus: {}, days: {}, exportedAt: 0 })
    const cost = num(r.cost)
    const credits = num(r.credits)
    mo.cost += cost
    mo.credits += credits
    mo.exportedAt = Math.max(mo.exportedAt, num(r.exported))
    // 구글이 이 달에 쓴 환율(1달러 = 몇 원). 사용량 화면의 "더 쓰면 얼마" 추정에 씀
    if (num(r.rate) > 0) mo.rate = Math.max(mo.rate ?? 0, num(r.rate))
    const key = `${r.service}|${r.sku}|${r.unit ?? ''}`
    const s = (mo.skus[key] ??= { service: r.service ?? '', sku: r.sku ?? '', unit: r.unit ?? '', amount: 0, cost: 0, credits: 0 })
    s.amount += num(r.amount)
    s.cost += cost
    s.credits += credits
    if (r.d) {
      const d = (mo.days[r.d] ??= { day: r.d, cost: 0, credits: 0 })
      d.cost += cost
      d.credits += credits
    }
  }
  for (const mo of Object.values(out)) {
    mo.net = round2(mo.cost + mo.credits)
    mo.cost = round2(mo.cost)
    mo.credits = round2(mo.credits)
    mo.skus = Object.values(mo.skus)
      .map((s) => ({ ...s, amount: Math.round(s.amount * 1000) / 1000, cost: round2(s.cost), credits: round2(s.credits), net: round2(s.cost + s.credits) }))
      .sort((a, b) => b.cost - a.cost || a.sku.localeCompare(b.sku))
    mo.days = Object.values(mo.days)
      .map((d) => ({ day: d.day, cost: round2(d.cost), credits: round2(d.credits), net: round2(d.cost + d.credits) }))
      .sort((a, b) => (a.day < b.day ? 1 : -1))
  }
  return out
}

/**
 * 하루 한 번 청구 금액 모으기. 결과는 admin/billing:
 * { status: 'ok'|'empty'|'noExport'|'error', checkedAt, checkedDay, table, error?, bytes, months: { 'YYYY-MM': 요약 } }
 * 실패해도 지난번 months는 그대로 둔다.
 */
export async function collectBilling({ db, FieldValue, gcp, now = Date.now(), force = false, dry = false, log = console.log }) {
  const ref = db.doc('admin/billing')
  const prev = (await ref.get()).data() ?? null
  if (!shouldRun(prev, now, force)) return { skipped: true }
  const k = kst(now)
  const base = { checkedAt: now, checkedDay: k.day }
  let next
  try {
    const t = prev?.table && (prev.status === 'ok' || prev.status === 'empty') ? prev.table : await findExportTable(gcp)
    if (!t) {
      next = { ...base, status: 'noExport', table: null, error: null }
      log('청구 금액: 결제 내보내기 표가 아직 없음')
    } else {
      const im = invoiceMonths(now)
      const { rows, bytes } = await runQuery(gcp, t, [im.current, im.previous])
      const got = summarize(rows)
      const months = { ...(prev?.months ?? {}), ...got }
      // 오래된 달 지우기
      const keep = Object.keys(months).sort().reverse().slice(0, KEEP_MONTHS)
      for (const m of Object.keys(months)) if (!keep.includes(m)) delete months[m]
      // 표는 있는데 줄이 하나도 없으면(내보내기를 켠 직후) empty로 두고 매시 다시 확인
      next = { ...base, status: Object.keys(months).length ? 'ok' : 'empty', table: t, error: null, bytes, months }
      log(`청구 금액 저장: ${Object.keys(got).join(', ') || '데이터 없음'} (${rows.length}줄, ${bytes}B)`)
    }
  } catch (e) {
    const msg = String(e?.message ?? e).slice(0, 300)
    // 표를 못 찾게 됐으면(지움) 다음 실행 때 다시 찾도록 table 비움
    next = { ...base, status: 'error', error: msg, table: /Not found/i.test(msg) ? null : (prev?.table ?? null), months: prev?.months ?? {} }
    log('청구 금액 실패:', msg)
  }
  // 값 없는 칸(undefined)은 Firestore가 거부해서 JSON으로 한 번 걸러 낸다
  if (!dry) await ref.set({ ...JSON.parse(JSON.stringify(next)), updatedAt: FieldValue.serverTimestamp() })
  return next
}
