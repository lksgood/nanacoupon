// 앱 관리자 "사용량" 탭: Firebase 무료 한도 대비 사용량. 데이터는 admin/usage(매시 정각 서버가 모음).
// 유통기한 앱의 src/components/UsagePanel.tsx를 옮긴 것이라 이름과 순서를 똑같이 둔다. 한쪽을 고치면 같이 고친다.
// 위쪽은 화면 글자를 만드는 순수 함수, 맨 아래 createUsagePanel이 자료를 받아 그리고 누르기를 처리한다.
import {
  FREE, PRICE, FALLBACK_KRW_PER_USD, GLOBAL_LABEL, STORAGE_FREE_REGIONS,
  formatBytes, formatCount, formatLimit, isStale, kstShort, level, percent, percentLabel, scheduleLabel, dayLabel, regionLabel,
} from './usage.js';
import { formatAmount, formatMoney, monthLabel, serviceLabel } from './billing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 무료 한도 범위: account = 같은 결제 계정의 프로젝트들이 나눠 씀, project = 프로젝트마다 따로 */
const SCOPE_NAME = { account: '결제 계정 공용', project: '프로젝트별' };
const SCOPE_SHORT = { account: '다른 프로젝트와 나눠 씀', project: '이 앱 혼자 씀' };
const SCOPE_TEXT = {
  account: '같은 결제 계정에 묶인 다른 프로젝트와 나눠 써요(숫자는 이 앱 것만)',
  project: '이 앱 혼자 써요',
};

const SVC = {
  fs: '데이터베이스(Firestore)',
  ho: '앱 파일(Hosting)',
  st: '사진 저장소(Storage)',
  fn: '서버 함수(Cloud Functions)',
  sc: '예약 작업(Cloud Scheduler)',
  ar: '함수 이미지 보관(Artifact Registry)',
  build: '배포 빌드(Cloud Build)',
  bq: '청구 금액 조회(BigQuery)',
  logs: '로그(Cloud Logging)',
  auth: '로그인(Authentication)',
};
const HOSTING_REGION = '전 세계(CDN, 리전 없음)';
const STORAGE_REGION_WARN = '사진 저장소 위치는 무료 한도가 없어요(us-west1·us-central1·us-east1만).';

const SECTION_NAME = {
  firestore: '데이터베이스',
  storage: '사진 저장소',
  functions: '서버 함수',
  scheduler: '예약 작업',
  hosting: '앱 파일',
  compute: '함수 실행 시간',
  artifacts: '함수 이미지 보관',
  build: '배포 빌드 시간',
  other: '로그·기타 저장소',
  auth: '로그인 사용자',
  bigquery: '청구 금액 조회(BigQuery)',
  locations: '위치(리전)',
};
const FN_NAME = { expiryPush: '매시 만료 알림·사용량 모으기' };

const PRICE_OF = {
  'fs-reads': PRICE.fsReads, 'fs-writes': PRICE.fsWrites, 'fs-deletes': PRICE.fsDeletes, 'fs-stored': PRICE.fsStored,
  'st-stored': PRICE.stStored, 'st-a': PRICE.stClassA, 'st-b': PRICE.stClassB, 'st-dl': PRICE.stDownload,
  'ho-stored': PRICE.hostingStored, 'ho-today': PRICE.hostingDaily,
  'fn-calls': PRICE.fnCalls, 'fn-cpu': PRICE.fnCpuSeconds, 'fn-mem': PRICE.fnMemGibSeconds,
  sc: PRICE.schedulerJobs, ar: PRICE.artifacts, build: PRICE.buildMinutes, logs: PRICE.logs, auth: PRICE.authUsers, bq: PRICE.bqScanned,
};

/** "약 47원" / "약 1원 미만". 큰 값은 천 단위 */
export function approxWon(usd, rate) {
  const w = usd * rate.krw;
  if (w < 1) return '약 1원 미만';
  const r = w < 10 ? Math.round(w * 10) / 10 : w < 1000 ? Math.round(w) : Math.round(w / 10) * 10;
  return `약 ${r.toLocaleString('ko-KR')}원`;
}

const itemPct = (it) => percent(it.used, it.limit);
export const itemLevel = (it) => (it.countOnly ? ((it.used ?? 0) > it.limit ? 'danger' : 'ok') : level(itemPct(it)));
function itemPctLabel(it) {
  const p = itemPct(it);
  return it.countOnly ? `${formatCount(it.used)} / ${it.limit}개` : p === null ? '값 없음' : percentLabel(p);
}
/** "데이터베이스(Firestore)" → "데이터베이스" */
const svcShort = (svc) => svc.replace(/\(.*\)$/, '');
const fullName = (it) => `${svcShort(it.svc)} ${it.name}`;
/** "2026-12-14" → "12. 14." */
const shortDay = (d) => `${Number(d.slice(5, 7))}. ${Number(d.slice(8, 10))}.`;
const pair = (used, limit, fmt) => `${fmt(used)} / ${fmt === formatCount ? formatLimit(limit) : fmt(limit)}`;

function trackHtml(it) {
  const p = itemPct(it);
  return `<div class="usage-track" role="meter" aria-label="${esc(fullName(it))}" aria-valuemin="0" aria-valuemax="100"${p === null ? '' : ` aria-valuenow="${Math.min(100, Math.round(p * 100) / 100)}"`} aria-valuetext="${p === null ? '값 없음' : esc(`${it.value}, ${percentLabel(p)}`)}"><div class="usage-fill ${itemLevel(it)}" style="width:${p === null || p === 0 ? 0 : `max(3px, ${Math.min(100, p)}%)`}"></div></div>`;
}

function rowHtml(it) {
  const lv = itemLevel(it);
  return `<li><button type="button" class="usage-item" data-testid="usage-${it.id}" data-u="open" data-id="${it.id}" data-level="${lv}">
    <span class="usage-item-head"><span class="usage-label">${esc(it.name)}</span><span class="usage-item-right"><span class="usage-pct ${lv}">${esc(itemPctLabel(it))}</span><span class="usage-chev" aria-hidden="true">›</span></span></span>
    ${trackHtml(it)}<span class="usage-item-sub">${esc(it.value)}${it.stale ? ' · 지난번 값' : ''}</span></button></li>`;
}

/** 같은 서비스끼리 칸 하나(제목 = 서비스 이름) */
function rowsHtml(items) {
  const groups = [];
  for (const it of items) {
    const g = groups.find((x) => x[0].svc === it.svc);
    if (g) g.push(it);
    else groups.push([it]);
  }
  return groups.map((g) => `<section class="usage-svc" data-testid="usage-svc-${g[0].id}"><h4 class="usage-svc-title">${esc(g[0].svc)}</h4><ul class="usage-items">${g.map(rowHtml).join('')}</ul></section>`).join('');
}

/** 공용 → 프로젝트별 순서로 묶고, 그 안은 서비스별 칸 */
function scopeGroupsHtml(items) {
  return ['account', 'project'].map((sc) => {
    const g = items.filter((it) => it.scope === sc);
    if (!g.length) return '';
    return `<div class="usage-scope-group"><h3 class="usage-group" data-testid="usage-group-${sc}"><b>[${SCOPE_NAME[sc]}]</b> <small>${SCOPE_SHORT[sc]}</small></h3>${rowsHtml(g)}</div>`;
  }).join('');
}

/** 항목을 누르면 뜨는 팝업 */
export function detailHtml(it, rate, hostingDays) {
  const extra = typeof it.extra === 'function' ? it.extra(hostingDays) : it.extra;
  const dl = [`<dt>무료 한도</dt><dd data-testid="usage-detail-scope"><b>[${SCOPE_NAME[it.scope]}]</b> ${SCOPE_TEXT[it.scope]}</dd>`];
  if (it.region) dl.push(`<dt>위치</dt><dd data-testid="usage-detail-region">${esc(it.region)}</dd>`);
  if (it.when) dl.push(`<dt>기준</dt><dd>${esc(it.when)}</dd>`);
  if (it.price) dl.push(`<dt>한도 넘으면</dt><dd data-testid="usage-detail-price">${esc(it.price.per)} <b>${approxWon(it.price.usd, rate)}</b></dd>`);
  return `<div class="overlay-scrim" data-action="scrim"><section class="sheet usage-sheet" role="dialog" aria-modal="true" aria-label="${esc(fullName(it))}" data-testid="usage-detail"><div class="grabber"></div>
    <header class="usage-sheet-head"><h2 class="sh-title">${esc(fullName(it))}</h2><button type="button" class="btn btn-sm btn-bordered" data-action="viewer-close">닫기</button></header>
    <p class="muted small" data-testid="usage-detail-svc">${esc(it.svc)}</p>
    <div class="usage-detail-big"><b data-testid="usage-detail-value">${esc(it.value)}</b><span class="usage-pct ${itemLevel(it)}">${esc(itemPctLabel(it))}</span></div>
    ${trackHtml(it)}
    ${it.stale ? '<p class="usage-warn small">이번에 못 가져와서 지난번 값을 보여 드려요.</p>' : ''}
    <dl class="usage-dl">${dl.join('')}</dl>
    ${it.price ? `<p class="muted small" data-testid="usage-detail-price-note">추정치예요. 구글 공개 요금표와 ${rate.fromBilling ? '구글 결제 환율' : '대략 환율'}(1달러 약 ${Math.round(rate.krw).toLocaleString('ko-KR')}원)로 계산해서 지역·환율에 따라 달라요. 무료 한도 안에서는 0원이고, 넘은 만큼만 내요.</p>` : ''}
    ${it.regionWarn ? `<p class="usage-warn small">${esc(it.regionWarn)}</p>` : ''}
    ${it.note ? `<p class="muted small">${esc(it.note)}</p>` : ''}
    ${extra ?? ''}</section></div>`;
}

/** 구글 청구 금액(BigQuery 결제 내보내기, 하루 한 번) */
function billingHtml(b, pick) {
  const months = Object.keys(b.months ?? {}).sort().reverse();
  const m = b.months?.[pick && months.includes(pick) ? pick : months[0]];
  const cur = m?.currency ?? 'KRW';
  const paid = m ? m.skus.filter((s) => s.cost !== 0 || s.credits !== 0) : [];
  const zero = m ? m.skus.length - paid.length : 0;
  let html = '<p class="muted small usage-sub"><b>[결제 계정 공용]</b> 결제 보고서 금액을 하루 한 번(아침 7시쯤) 가져와요. 구글이 몇 시간 늦게 반영해요.</p>';
  if (b.status === 'noExport') html += '<p class="usage-warn small" data-testid="billing-noexport">아직 결제 내보내기 데이터가 없어요. Google Cloud 콘솔 &gt; 결제 &gt; 결제 내보내기에서 &quot;표준 사용량 비용&quot;을 이 프로젝트(nanacoupon)의 BigQuery 데이터 세트로 켜 주세요. 켠 뒤 첫 데이터는 몇 시간 걸리고, 그 뒤 첫 정각에 여기 나와요.</p>';
  if (b.status === 'empty' && !m) html += `<p class="usage-warn small" data-testid="billing-empty">${kstShort(b.checkedAt)}에 확인했는데 결제 내보내기 표(nanacoupon의 billing_export)에 아직 금액 줄이 하나도 없어요. 내보내기를 켠 뒤 첫 데이터는 보통 하루 안에 쌓이는데, 오래 이대로면 콘솔 &gt; 결제 &gt; 결제 내보내기가 이 프로젝트 결제 계정에서 켜져 있는지 확인해 주세요. 매시 정각에 다시 확인해요.</p>`;
  if (b.status === 'error') html += `<p class="usage-warn small" data-testid="billing-error">${kstShort(b.checkedAt)}에 금액을 못 가져왔어요${m ? '. 아래는 지난번 값이에요' : ''}. 내일 다시 시도해요. (${esc(b.error)})</p>`;
  if (m) {
    html += '<div data-testid="billing">';
    if (months.length > 1) html += `<label class="usage-pick"><span>달</span><select data-u="bill-pick" data-testid="billing-pick">${months.map((x) => `<option value="${esc(x)}"${x === m.month ? ' selected' : ''}>${monthLabel(x)}</option>`).join('')}</select></label>`;
    html += `<div class="billing-total" data-testid="billing-total"><span class="usage-label">${monthLabel(m.month)} 실제 낼 금액</span><strong class="billing-net${m.net > 0.5 ? ' due' : ''}">${formatMoney(m.net, cur)}</strong></div>
      <p class="muted small billing-calc" data-testid="billing-calc">사용 금액 ${formatMoney(m.cost, cur)} − 무료·할인 ${formatMoney(Math.abs(m.credits), cur)}${m.exportedAt ? ` · ${kstShort(m.exportedAt)}까지 반영` : ''}</p>`;
    if (m.skus.length > 0) html += `<details class="usage-days" data-k="skus"><summary>항목별 보기</summary><ul class="billing-skus" data-testid="billing-skus">${paid.map((s) => `<li><div class="billing-sku-head"><span class="billing-sku-name">${esc(serviceLabel(s.service))}</span><strong>${formatMoney(s.net, cur)}</strong></div><span class="muted small">${esc(s.sku)}</span><span class="small billing-sku-calc">${esc(formatAmount(s.amount, s.unit))} · ${formatMoney(s.cost, cur)} − ${formatMoney(Math.abs(s.credits), cur)}</span></li>`).join('')}</ul>${zero > 0 ? `<p class="muted small">${paid.length ? '나머지 ' : ''}${zero}개 항목은 사용 금액이 0원이에요.</p>` : ''}</details>`;
    if (m.days.length > 0) html += `<details class="usage-days" data-k="days"><summary>날짜별 보기</summary><table class="usage-table" data-testid="billing-days"><thead><tr><th scope="col">날짜</th><th scope="col">사용 금액</th><th scope="col">실제</th></tr></thead><tbody>${m.days.map((d) => `<tr><th scope="row">${shortDay(d.day)}</th><td>${formatMoney(d.cost, cur)}</td><td>${formatMoney(d.net, cur)}</td></tr>`).join('')}</tbody></table><p class="muted small">날짜는 미국 서부 기준 하루예요. 무료 한도는 달 단위로 빠져서 날짜별 실제 금액이 그날 사용 금액보다 적거나 0원일 수 있어요.</p></details>`;
    html += '</div>';
  }
  if (!m && b.status === 'ok') html += '<p class="muted small">이번 달 청구 데이터가 아직 없어요.</p>';
  return `<div class="usage-bill" data-testid="billing-section">${html}</div>`;
}

/** 그 달 날짜별 표(엑셀처럼): 날짜, DB 읽기·쓰기·삭제, 앱 파일 내려받은 양. 맨 아래 합계 */
function monthTableHtml(days) {
  const cols = [
    [(d) => d.firestore?.reads, FREE.fsReads, (x) => x.toLocaleString()],
    [(d) => d.firestore?.writes, FREE.fsWrites, (x) => x.toLocaleString()],
    [(d) => d.firestore?.deletes, FREE.fsDeletes, (x) => x.toLocaleString()],
    [(d) => d.hosting?.todaySentBytes, FREE.hostingDaily, formatBytes],
  ];
  const sum = (get) => days.reduce((a, d) => a + (get(d) ?? 0), 0);
  // 값이 있는 날로만 나눔
  const avg = (get) => {
    const k = days.filter((d) => get(d) != null).length;
    return k ? sum(get) / k : 0;
  };
  const cell = (v, lim, fmt) => `<td${v != null && v >= lim * 0.5 ? ` class="${v >= lim * 0.8 ? 'danger' : 'warn'}"` : ''}>${v == null ? '-' : fmt(v)}</td>`;
  return `<div class="usage-table-wrap"><table class="usage-table usage-month-grid" data-testid="usage-month-table">
    <thead><tr><th scope="col">날짜</th><th scope="col">읽기</th><th scope="col">쓰기</th><th scope="col">삭제</th><th scope="col">앱 파일</th></tr></thead>
    <tbody>${[...days].reverse().map((d) => `<tr><th scope="row">${dayLabel(d.day)}</th>${cols.map(([get, lim, fmt]) => cell(get(d), lim, fmt)).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">합계</th>${cols.map(([get, , fmt]) => `<td>${fmt(sum(get))}</td>`).join('')}</tr>
    <tr data-testid="usage-month-avg"><th scope="row">하루 평균</th>${cols.map(([get, , fmt]) => `<td>${fmt(fmt === formatBytes ? avg(get) : Math.round(avg(get)))}</td>`).join('')}</tr></tfoot></table>
    <p class="muted small">날짜는 미국 서부 기준 하루예요. 하루 한도의 절반을 넘은 칸은 주황, 80%를 넘은 칸은 빨강이에요.</p></div>`;
}

/** 앱 파일 지난 7일(날짜별 지난 기록에서). 팝업을 열 때만 읽음. undefined = 불러오는 중 */
function hostingWeekHtml(days) {
  if (days === undefined) return '<p class="muted small">지난 7일 불러오는 중…</p>';
  if (!days.length) return '';
  return `<details class="usage-days" data-k="week" open><summary>지난 7일</summary><table class="usage-table" data-testid="usage-ho-days"><thead><tr><th scope="col">날짜</th><th scope="col">내려받은 양</th></tr></thead><tbody>${[...days].reverse().map((d) => {
    const v = d.hosting?.todaySentBytes;
    const lv = v == null ? 'ok' : level(percent(v, FREE.hostingDaily));
    return `<tr><th scope="row">${shortDay(d.day)}</th><td${lv === 'ok' ? '' : ` class="${lv}"`}>${v == null ? '-' : formatBytes(v)}</td></tr>`;
  }).join('')}</tbody></table><p class="muted small">날짜는 미국 서부 기준 하루예요. 하루 한도는 ${formatBytes(FREE.hostingDaily)}예요.</p></details>`;
}

/** 사용량 문서 → 화면에 보일 항목들. 항목: { id, tab, scope, svc, name, used, limit, value, … } */
export function buildItems(u, { past = false, monthDays } = {}) {
  // 지난 기록이면 "오늘"·"이번 달" 대신 "그날"·"그 달"
  const TODAY = past ? '그날' : '오늘';
  const MONTH = past ? '그 달(그날까지)' : '이번 달';
  const { firestore: fs, storage: st, functions: fn, scheduler: sc, hosting: ho, compute: cp, artifacts: ar, build: bd, other: ot, auth: au, bigquery: bq, locations: loc } = u;
  const stBytes = st && st.liveBytes != null ? st.liveBytes + (st.softDeletedBytes ?? 0) : null;
  const region = (code) => regionLabel(code) || undefined;
  // 지난 기록엔 "다시 채워져요"(지금 기준) 대신 그날 기준이라고만
  const dayReset = (at) => (past ? '그날(미국 서부 하루) 끝 기준' : at ? `한국 시간 ${kstShort(at)}에 다시 채워져요` : undefined);
  const monthFrom = (at) => (at ? `${MONTH} 사용량 · ${kstShort(at)}부터 셈` : `${MONTH} 사용량`);
  const fsRegion = region(loc?.firestore);
  const items = [];

  if (monthDays) {
    // 달 보기: 하루 한도 항목은 그 달 날짜별 기록으로(가장 많은 날 기준 막대)
    const mk = (id, svc, label, limit, fmt, get, unitLimit) => {
      const vals = monthDays.map((d) => ({ day: d.day, v: get(d) })).filter((x) => x.v != null);
      if (!vals.length) return;
      const top = vals.reduce((a, x) => (x.v > a.v ? x : a));
      items.push({
        id, tab: 'day', scope: 'project', svc, name: `가장 많은 날 ${label}`, used: top.v, limit,
        value: `${fmt(top.v)} / ${unitLimit} (${shortDay(top.day)})`,
        region: svc === SVC.ho ? HOSTING_REGION : fsRegion,
        when: `그 달 날짜별 기록 ${vals.length}일(미국 서부 하루)`,
      });
    };
    mk('fs-reads', SVC.fs, '읽기', FREE.fsReads, formatCount, (d) => d.firestore?.reads, formatLimit(FREE.fsReads));
    mk('fs-writes', SVC.fs, '쓰기', FREE.fsWrites, formatCount, (d) => d.firestore?.writes, formatLimit(FREE.fsWrites));
    mk('fs-deletes', SVC.fs, '삭제', FREE.fsDeletes, formatCount, (d) => d.firestore?.deletes, formatLimit(FREE.fsDeletes));
    mk('ho-today', SVC.ho, '내려받은 양', FREE.hostingDaily, formatBytes, (d) => d.hosting?.todaySentBytes, formatBytes(FREE.hostingDaily));
  } else {
    if (fs) {
      const week = fs.days?.length ? `<details class="usage-days" data-k="week" open><summary>지난 7일</summary><table class="usage-table" data-testid="usage-fs-days"><thead><tr><th scope="col">날짜</th><th scope="col">읽기</th><th scope="col">쓰기</th><th scope="col">삭제</th></tr></thead><tbody>${fs.days.map((d) => `<tr><th scope="row">${shortDay(d.day)}</th><td>${d.reads.toLocaleString()}</td><td>${d.writes.toLocaleString()}</td><td>${d.deletes.toLocaleString()}</td></tr>`).join('')}</tbody></table><p class="muted small">날짜는 미국 서부 기준 하루(한국 시간 오후 5시~다음 날 오후 5시, 여름엔 4시)예요.</p></details>` : '';
      const base = { tab: 'day', scope: 'project', svc: SVC.fs, region: fsRegion, when: dayReset(fs.resetAt), stale: fs.ok === false, extra: week };
      items.push(
        { ...base, id: 'fs-reads', name: `${TODAY} 읽기`, used: fs.reads, limit: FREE.fsReads, value: pair(fs.reads, FREE.fsReads, formatCount) },
        { ...base, id: 'fs-writes', name: `${TODAY} 쓰기`, used: fs.writes, limit: FREE.fsWrites, value: pair(fs.writes, FREE.fsWrites, formatCount) },
        { ...base, id: 'fs-deletes', name: `${TODAY} 삭제`, used: fs.deletes, limit: FREE.fsDeletes, value: pair(fs.deletes, FREE.fsDeletes, formatCount) },
      );
    }
    if (ho) items.push({
      id: 'ho-today', tab: 'day', scope: 'project', svc: SVC.ho, name: `${TODAY} 내려받은 양`, used: ho.todaySentBytes, limit: FREE.hostingDaily,
      value: pair(ho.todaySentBytes, FREE.hostingDaily, formatBytes), region: HOSTING_REGION, when: dayReset(ho.resetAt), stale: ho.ok === false,
      note: `앱 화면·바코드 인식 파일. ${MONTH} 합계 ${formatBytes(ho.monthSentBytes)}`,
      weekEnd: ho.day, extra: hostingWeekHtml,
    });
  }
  if (st) {
    const base = {
      tab: 'month', scope: 'account', svc: SVC.st, region: region(loc?.storage), when: monthFrom(st.monthStart), stale: st.ok === false,
      regionWarn: loc?.storage && !STORAGE_FREE_REGIONS.includes(loc.storage) ? STORAGE_REGION_WARN : undefined,
    };
    items.push(
      { ...base, id: 'st-dl', name: '내려받은 데이터', used: st.downloadBytes, limit: FREE.stDownload, value: pair(st.downloadBytes, FREE.stDownload, formatBytes) },
      {
        ...base, id: 'st-stored', name: '저장 용량', used: stBytes, limit: FREE.stStored, value: pair(stBytes, FREE.stStored, formatBytes), when: '지금 저장된 양(한 달 평균으로 셈)',
        note: `사진 파일 ${formatCount(st.objects)}개${st.softDeletedBytes ? ` · 지운 파일 7일 보관분 ${formatBytes(st.softDeletedBytes)} 포함` : ''}. 하루에 한 번쯤 바뀌어요.`,
      },
      { ...base, id: 'st-a', name: '올리기 등 요청', used: st.classA, limit: FREE.stClassA, value: pair(st.classA, FREE.stClassA, formatCount), note: '사진 올리기·바꾸기·목록 보기' },
      { ...base, id: 'st-b', name: '내려받기 등 요청', used: st.classB, limit: FREE.stClassB, value: pair(st.classB, FREE.stClassB, formatCount), note: '사진 불러오기(폰에 저장된 사진은 다시 안 셈)' },
    );
  }
  if (fn) {
    const fnRegion = region(loc?.functions);
    const fnList = `<p class="${fn.errors || fn.last24h?.errors ? 'usage-warn small' : 'muted small'}" data-testid="usage-fn-errors">오류: ${MONTH} ${fn.errors.toLocaleString()}번 · 지난 24시간 ${(fn.last24h?.errors ?? 0).toLocaleString()}번</p>
      <ul class="usage-plain">${Object.entries(fn.fns).sort((a, b) => b[1].calls - a[1].calls).map(([name, f]) => `<li><span>${esc(FN_NAME[name] ?? name)}</span><span class="muted">${f.calls.toLocaleString()}번${f.errors ? ` (오류 ${f.errors.toLocaleString()})` : ''}</span></li>`).join('')}</ul>`;
    items.push({ id: 'fn-calls', tab: 'month', scope: 'account', svc: SVC.fn, name: '호출', used: fn.calls, limit: FREE.fnCalls, value: pair(fn.calls, FREE.fnCalls, formatCount), region: fnRegion, when: monthFrom(fn.monthStart), stale: fn.ok === false, extra: fnList });
    if (cp) items.push(
      { id: 'fn-cpu', tab: 'month', scope: 'account', svc: SVC.fn, name: 'CPU 시간', used: cp.cpuSeconds, limit: FREE.fnCpuSeconds, value: `${formatCount(cp.cpuSeconds)}초 / ${formatLimit(FREE.fnCpuSeconds)}초`, region: fnRegion, when: monthFrom(cp.monthStart), stale: cp.ok === false },
      { id: 'fn-mem', tab: 'month', scope: 'account', svc: SVC.fn, name: '메모리 시간', used: cp.memGibSeconds, limit: FREE.fnMemGibSeconds, value: `${formatCount(cp.memGibSeconds)} / ${formatLimit(FREE.fnMemGibSeconds)} GiB·초`, region: fnRegion, when: monthFrom(cp.monthStart), stale: cp.ok === false },
    );
  }
  if (sc) items.push({
    id: 'sc', tab: 'month', scope: 'account', svc: SVC.sc, name: '무료 예약 사용', used: sc.count, limit: FREE.schedulerJobs, countOnly: true, value: `${sc.count}개 / ${FREE.schedulerJobs}개`,
    region: region(loc?.scheduler), stale: sc.ok === false, note: '결제 계정 하나에 3개까지 무료예요. 멈춘 예약도 개수에 들어가요.',
    extra: `<ul class="usage-jobs" data-testid="usage-jobs">${sc.jobs.map((j) => `<li><div class="usage-job-head"><strong>${esc(FN_NAME[j.name] ?? j.name)}</strong>${j.state !== 'ENABLED' ? `<span class="usage-paused">${j.state === 'PAUSED' ? '멈춤' : esc(j.state)}</span>` : ''}${j.failed ? '<span class="usage-bad">마지막 실행 실패</span>' : ''}</div><span class="small">${esc(scheduleLabel(j.schedule))} · 마지막 실행 ${j.lastRunAt ? kstShort(j.lastRunAt) : '없음'}</span></li>`).join('')}</ul>`,
  });
  if (ar) items.push({ id: 'ar', tab: 'month', scope: 'account', svc: SVC.ar, name: '보관 용량', used: ar.bytes, limit: FREE.artifacts, value: pair(ar.bytes, FREE.artifacts, formatBytes), region: region(loc?.artifacts), stale: ar.ok === false, when: '지금 보관된 양', note: '배포한 서버 함수 실행 파일이에요. 하루 지난 옛 파일은 자동으로 지워요.' });
  if (bd) items.push({ id: 'build', tab: 'month', scope: 'account', svc: SVC.build, name: '빌드 시간', used: bd.minutes, limit: FREE.buildMinutes, value: `${formatCount(bd.minutes)}분 / ${formatCount(FREE.buildMinutes)}분`, region: region(loc?.build), stale: bd.ok === false, when: monthFrom(bd.monthStart), note: `${MONTH} 함수 배포 ${formatCount(bd.count)}번` });
  if (bq) items.push({ id: 'bq', tab: 'month', scope: 'account', svc: SVC.bq, name: '조회로 훑은 양', used: bq.scannedBytes, limit: FREE.bqScanned, value: pair(bq.scannedBytes, FREE.bqScanned, formatBytes), region: region(loc?.bigquery), stale: bq.ok === false, when: monthFrom(bq.monthStart), note: `조회로 훑은 양(한 번에 최소 10MB로 셈) · 저장 ${formatBytes(bq.storedBytes ?? 0)} / ${formatBytes(FREE.bqStored)}` });
  if (fs) items.push({ id: 'fs-stored', tab: 'month', scope: 'project', svc: SVC.fs, name: '저장 용량', used: fs.storedBytes, limit: FREE.fsStored, value: pair(fs.storedBytes, FREE.fsStored, formatBytes), region: fsRegion, stale: fs.ok === false, when: '지금 저장된 양', note: '색인 포함. 하루에 한 번쯤 바뀌어요.' });
  if (ho) items.push({
    id: 'ho-stored', tab: 'month', scope: 'project', svc: SVC.ho, name: '저장 용량', used: ho.storedBytes, limit: FREE.hostingStored, value: pair(ho.storedBytes, FREE.hostingStored, formatBytes), region: HOSTING_REGION, stale: ho.ok === false, when: '지금 저장된 양',
    note: `배포한 옛 버전까지 포함해요. ${ho.maxVersions ? `최근 ${ho.maxVersions}개 버전만 남겨요.` : ho.maxVersions === 0 ? '옛 버전을 지우지 않고 모두 남기고 있어요.' : ''}`,
  });
  if (ot) items.push({ id: 'logs', tab: 'month', scope: 'project', svc: SVC.logs, name: '저장한 로그', used: ot.logBytes, limit: FREE.logs, value: pair(ot.logBytes, FREE.logs, formatBytes), region: region(loc?.logging), stale: ot.ok === false, when: monthFrom(undefined), note: '서버 기록이에요.' });
  if (au) items.push({ id: 'auth', tab: 'month', scope: 'project', svc: SVC.auth, name: '로그인한 사람', used: au.monthlyUsers, limit: FREE.authUsers, value: `${formatCount(au.monthlyUsers)}명 / ${formatLimit(FREE.authUsers)}명`, region: GLOBAL_LABEL, stale: au.ok === false, when: monthFrom(au.monthStart), note: '로그인한 사람 수예요.' });

  for (const it of items) it.price = PRICE_OF[it.id];
  // 날짜 하나를 고르면 그날 하루 항목만(그 달 누적은 달로 보기에서)
  return past && !monthDays ? items.filter((it) => it.tab === 'day') : items;
}

/** 환율: 구글 결제 데이터에 있는 가장 최근 달 환율, 없으면 대략 값 */
export function rateOf(billing) {
  const r = Object.values(billing?.months ?? {}).filter((m) => (m.rate ?? 0) > 0).sort((a, b) => (a.month < b.month ? 1 : -1))[0]?.rate;
  return r ? { krw: r, fromBilling: true } : { krw: FALLBACK_KRW_PER_USD, fromBilling: false };
}

export function bodyHtml(u, { past = false, billing = null, monthDays, tab = 'day', billPick = '', now = Date.now() } = {}) {
  const items = buildItems(u, { past, monthDays });
  const late = !past && isStale(u.collectedAt, now);
  const failed = Object.keys(u.errors ?? {});
  const showBill = !past && !!billing;
  const monthMode = !!monthDays;
  const dayOnly = past && !monthMode;
  const curTab = dayOnly || (tab === 'bill' && !showBill) ? 'day' : tab;
  const loc = u.locations;
  const ot = u.other;
  const alerts = items.filter((it) => itemLevel(it) !== 'ok').sort((a, b) => (itemPct(b) ?? 0) - (itemPct(a) ?? 0));
  const storageRegionBad = !!loc?.storage && !STORAGE_FREE_REGIONS.includes(loc.storage);
  const bm = billing?.months ? billing.months[Object.keys(billing.months).sort().reverse()[0]] : undefined;

  // 하루 한도 안내는 탭을 바꿔도 탭 줄이 밀리지 않게 지금 보기의 모든 탭에 둔다
  let html = past ? '' : '<p class="muted small usage-top" data-testid="usage-reset">하루 한도는 한국 시간 오후 5시(여름엔 4시)에 다시 채워져요.</p>';
  html += `<p class="muted small usage-top" data-testid="usage-collected">${past ? `지난 기록 · ${kstShort(u.collectedAt)} 기준(미국 서부 하루 끝)` : `현재: ${kstShort(u.collectedAt)} 기준 · 매시 정각에 새로 모아요.`}</p>`;
  if (late) html += '<p class="usage-warn small">2시간 넘게 새로 모으지 못했어요. 서버 함수가 멈췄는지 확인이 필요해요.</p>';
  if (failed.length) html += `<p class="usage-warn small" data-testid="usage-errors">이번에 못 가져온 부분이 있어요: ${esc(failed.map((k) => SECTION_NAME[k] ?? k).join(', '))}</p>`;

  html += '<div class="usage-summary" data-testid="usage-summary">';
  if (showBill && bm) html += `<div class="usage-summary-top" data-testid="usage-summary-bill"><span class="muted small">${monthLabel(bm.month)} 구글 청구 금액</span><b class="billing-net${bm.net > 0.5 ? ' due' : ''}">${formatMoney(bm.net, bm.currency ?? 'KRW')}</b></div>`;
  html += alerts.map((it) => `<button type="button" class="usage-alert ${itemLevel(it)}" data-testid="usage-alert-${it.id}" data-u="open" data-id="${it.id}"><span>${esc(fullName(it))}</span><span>${esc(itemPctLabel(it))}</span></button>`).join('');
  if (storageRegionBad) html += `<p class="usage-alert warn">${STORAGE_REGION_WARN}</p>`;
  if (!alerts.length && !storageRegionBad) html += '<p class="usage-ok" data-testid="usage-summary-ok">✓ 모든 항목이 무료 한도의 절반 아래예요</p>';
  html += '</div>';

  if (!dayOnly) {
    const tabs = [['day', monthMode ? '하루 한도' : past ? '그날' : '오늘'], ['month', past ? '그 달' : '이번 달'], ...(showBill ? [['bill', '청구 금액']] : [])];
    html += `<div class="usage-seg" role="tablist" aria-label="사용량 나눠 보기">${tabs.map(([id, label]) => `<button type="button" role="tab" aria-selected="${curTab === id}" class="${curTab === id ? 'on' : ''}" data-testid="usage-tab-${id}" data-u="tab" data-id="${id}">${label}</button>`).join('')}</div>`;
  }
  if (curTab === 'day') {
    html += `<div data-testid="usage-day">${scopeGroupsHtml(items.filter((it) => it.tab === 'day'))}`;
    if (monthMode) html += monthDays.length ? `<section class="usage-svc usage-month-table"><h4 class="usage-svc-title">날짜별 표</h4>${monthTableHtml(monthDays)}</section>` : '<p class="muted small" data-testid="usage-month-none">그 달 날짜별 기록이 없어요.</p>';
    html += `<p class="muted small usage-hint">${monthMode ? '달로 보면 하루 한도 항목은 그 달에 가장 많이 쓴 날 기준이에요.' : past ? '그날 하루(미국 서부 기준) 사용량이에요. 항목을 누르면 자세히 보여요.' : '항목을 누르면 자세히 보여요.'}</p></div>`;
  }
  if (curTab === 'month') {
    html += `<div data-testid="usage-month">${scopeGroupsHtml(items.filter((it) => it.tab === 'month'))}`;
    if (ot && ot.otherBytes > 0) html += `<p class="muted small usage-note" data-testid="usage-other">함수 소스 보관 ${formatBytes(ot.otherBytes)}: 서울 지역이라 무료 한도가 없지만 양이 아주 적어 한 달 1원도 안 돼요.</p>`;
    html += '<p class="muted small usage-hint">한 달 한도는 매달 1일(미국 서부 기준)에 다시 채워져요. 저장 용량은 지금 저장된 양이에요.</p></div>';
  }
  if (curTab === 'bill') html += billingHtml(billing, billPick);
  return html;
}

/** 지난 기록 고르기: "" = 지금, 날짜, "m:날짜"(그 달 마지막 기록) */
export function pickHtml(days, value) {
  if (!days?.length) return '';
  // 달마다 가장 늦은 날(그 달 마지막 기록)
  const months = new Map();
  for (const d of days) if (!months.has(d.slice(0, 7))) months.set(d.slice(0, 7), d);
  const opt = (v, label) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(label)}</option>`;
  return `<label class="usage-pick"><span>보기</span><select data-u="pick" data-testid="usage-pick">${opt('', '지금(오늘)')}<optgroup label="날짜별(그날 끝 기준)">${days.map((d) => opt(d, dayLabel(d))).join('')}</optgroup><optgroup label="월별(그 달 마지막 기록)">${[...months].map(([m, d]) => opt(`m:${d}`, monthLabel(m))).join('')}</optgroup></select></label>`;
}

/** endDay(태평양 날짜) 앞 n일의 시작 날짜. includeEnd면 endDay도 센다 */
export function recentFrom(endDay, includeEnd, n) {
  const [y, m, d] = endDay.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - (includeEnd ? n - 1 : n))).toISOString().slice(0, 10);
}

/**
 * 화면 조종. source: { watchAdminDoc(name, onData, onError) → 그만두기, fetchUsageDay(day), fetchUsageDays(from, to, includeEnd) }
 * watchAdminDoc의 onData는 문서가 없으면 null을 준다. 앱이 화면을 다시 그리면 mount를 다시 부르고, 떠날 때 unmount로 구독을 끊는다.
 */
export function createUsagePanel({ overlay, source, closeOverlay }) {
  let el = null;
  let stops = [];
  let s;
  const reset = () => { s = { usage: undefined, error: false, billing: undefined, days: undefined, pick: '', past: null, monthDays: undefined, tab: 'day', billPick: '', open: '', week: undefined }; };
  reset();
  const pastDay = () => s.pick.replace(/^m:/, '');
  const isMonth = () => s.pick.startsWith('m:');
  const shown = () => (s.pick ? s.past ?? { usage: undefined, error: false } : { usage: s.usage, error: s.error });

  // 새 값이 와서 다시 그려도 펼쳐 둔 표는 그대로 둔다
  function swap(root, html) {
    const was = new Map([...root.querySelectorAll('details[data-k]')].map((d) => [d.dataset.k, d.open]));
    root.innerHTML = html;
    root.querySelectorAll('details[data-k]').forEach((d) => { if (was.has(d.dataset.k)) d.open = was.get(d.dataset.k); });
  }
  const popup = () => overlay.querySelector('[data-testid="usage-detail"]');
  function drawPopup(first = false) {
    if (!first && !popup()) { s.open = ''; return; } // 닫았거나 다른 창이 떠 있다
    const { usage } = shown();
    const it = usage && s.open ? buildItems(usage, { past: !!s.pick, monthDays: isMonth() ? s.monthDays : undefined }).find((x) => x.id === s.open) : null;
    if (!it) { if (popup()) closeOverlay(); s.open = ''; return; }
    const top = popup()?.scrollTop ?? 0;
    overlay.onclick = null; // 닫기는 앱의 data-action(scrim, viewer-close)이 한다
    swap(overlay, detailHtml(it, rateOf(s.billing), s.week));
    popup().scrollTop = top;
  }
  function draw() {
    if (!el) return;
    const { usage, error } = shown();
    const head = pickHtml(s.days, s.pick);
    if (error) swap(el, `${head}<p class="usage-error">사용량을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>`);
    else if (usage === undefined || (isMonth() && s.monthDays === undefined)) swap(el, `${head}<p class="muted usage-empty">불러오는 중…</p>`);
    else if (usage === null) swap(el, `${head}<p class="muted usage-empty" data-testid="usage-empty">${s.pick ? '그날 기록이 없어요.' : '아직 모은 사용량이 없어요. 서버가 매시 정각에 모으니 다음 정각 뒤에 다시 열어 주세요.'}</p>`);
    else swap(el, `<div class="usage" data-testid="usage">${head}${bodyHtml(usage, { past: !!s.pick, billing: s.billing, monthDays: isMonth() ? s.monthDays : undefined, tab: s.tab, billPick: s.billPick })}</div>`);
    if (s.open) drawPopup();
  }

  function choose(pick) {
    Object.assign(s, { pick, past: null, monthDays: undefined, tab: 'day', billPick: '', open: '' });
    draw();
    if (!pick) return;
    const mine = s;
    const same = () => s === mine && s.pick === pick;
    source.fetchUsageDay(pastDay()).then((usage) => ({ usage, error: false }), () => ({ usage: null, error: true }))
      .then((r) => { if (same()) { s.past = r; draw(); } });
    if (isMonth()) {
      const m = pick.slice(2, 9);
      source.fetchUsageDays(`${m}-01`, `${m}-31`, true).catch(() => []).then((docs) => { if (same()) { s.monthDays = docs; draw(); } });
    }
  }
  function open(id) {
    s.open = id;
    s.week = undefined;
    drawPopup(true);
    const { usage } = shown();
    const it = usage && buildItems(usage, { past: !!s.pick, monthDays: isMonth() ? s.monthDays : undefined }).find((x) => x.id === id);
    if (!it?.weekEnd) return;
    const mine = s;
    const { pick } = s;
    source.fetchUsageDays(recentFrom(it.weekEnd, !!pick, 7), it.weekEnd, !!pick).catch(() => [])
      .then((docs) => { if (s === mine && s.open === id && s.pick === pick) { s.week = docs; drawPopup(); } });
  }
  function onClick(e) {
    const b = e.target.closest('button[data-u]');
    if (!b) return;
    if (b.dataset.u === 'open') open(b.dataset.id);
    if (b.dataset.u === 'tab') { s.tab = b.dataset.id; draw(); }
  }
  function onChange(e) {
    if (e.target.dataset.u === 'pick') choose(e.target.value);
    if (e.target.dataset.u === 'bill-pick') { s.billPick = e.target.value; draw(); }
  }

  return {
    mount(node) {
      if (stops.length) { node.replaceChildren(el); return; } // 앱이 화면을 다시 그려도 보던 상태 그대로 옮겨 붙인다
      el = node.ownerDocument.createElement('div');
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      node.replaceChildren(el);
      draw();
      stops = [
        source.watchAdminDoc('usage', (d) => { s.usage = d; s.error = false; draw(); }, () => { s.error = true; draw(); }),
        source.watchAdminDoc('usageHistory', (d) => { s.days = d?.days ?? []; draw(); }, () => { s.days = []; draw(); }),
        source.watchAdminDoc('billing', (d) => { s.billing = d; draw(); }, () => { s.billing = null; draw(); }),
      ];
    },
    unmount() {
      if (!el) return;
      stops.forEach((stop) => stop());
      stops = [];
      if (s.open && popup()) closeOverlay();
      el = null;
      reset();
    },
  };
}
