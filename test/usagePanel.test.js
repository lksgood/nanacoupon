// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createUsagePanel, bodyHtml, buildItems, itemLevel, recentFrom, approxWon, rateOf } from '../src/lib/usagePanel.js';
import { formatMoney } from '../src/lib/billing.js';
import { percentLabel, level, isStale, scheduleLabel, regionLabel } from '../src/lib/usage.js';

const H = 3600_000;
const now = Date.parse('2026-12-22T12:00:00Z');
const usage = (over = {}) => ({
  collectedAt: now, errors: {},
  firestore: { ok: true, day: '2026-12-22', resetAt: now + 20 * H, reads: 100, writes: 10, deletes: 0, storedBytes: 1000, days: [{ day: '2026-12-21', reads: 5, writes: 6, deletes: 7 }] },
  hosting: { ok: true, day: '2026-12-22', resetAt: now + 20 * H, storedBytes: 1, todaySentBytes: 1024, monthSentBytes: 2048, maxVersions: 0 },
  scheduler: { ok: true, count: 1, jobs: [{ name: 'expiryPush', schedule: '0 * * * *', state: 'ENABLED', lastRunAt: now, failed: false }] },
  ...over,
});
const tick = () => new Promise((r) => { setTimeout(r, 0); });

describe('항목 계산', () => {
  const find = (u, id, o) => buildItems(u, o).find((x) => x.id === id);
  it('절반, 80%, 넘음의 경계에서 색이 바뀐다', () => {
    const lv = (reads) => itemLevel(find(usage({ firestore: { ...usage().firestore, reads } }), 'fs-reads'));
    expect([0, 24_999, 25_000, 39_999, 40_000, 60_000].map(lv)).toEqual(['ok', 'ok', 'warn', 'warn', 'danger', 'danger']);
    expect(level(null)).toBe('ok');
  });
  it('예약은 3개를 다 써도 괜찮고, 4개부터 빨강이다', () => {
    const lv = (count) => itemLevel(find(usage({ scheduler: { ok: true, count, jobs: [] } }), 'sc'));
    expect([3, 4].map(lv)).toEqual(['ok', 'danger']);
  });
  it('못 모은 부분은 빼고 그린다', () => {
    expect(buildItems({ collectedAt: now })).toEqual([]);
    expect(bodyHtml({ collectedAt: now }, { now })).toContain('usage-summary-ok');
  });
  it('날짜를 고르면 하루 항목만, 달을 고르면 가장 많은 날이 나온다', () => {
    expect(buildItems(usage(), { past: true }).every((x) => x.tab === 'day')).toBe(true);
    const days = [{ day: '2026-12-20', firestore: { reads: 9 } }, { day: '2026-12-21', firestore: { reads: 30 } }, { day: '2026-12-22' }];
    expect(find(usage(), 'fs-reads', { past: true, monthDays: days }).value).toBe('30 / 5만 (12. 21.)');
  });
  it('서버가 준 글자는 태그로 풀리지 않는다', () => {
    const html = bodyHtml(usage({ errors: { '<img src=x>': 'x' } }), { now, tab: 'bill', billing: { status: 'error', error: '<script>', checkedAt: now } });
    expect(html).not.toMatch(/<script>|<img/);
  });
  it('표시 함수의 경계값', () => {
    expect([null, 0, 0.001, 0.5, 5, 50.4].map(percentLabel)).toEqual(['', '0%', '0.01% 미만', '0.50%', '5.0%', '50%']);
    expect([0, 0.4, 0.5, -2, null].map((n) => formatMoney(n))).toEqual(['0원', '1원 미만', '1원', '-2원', '-']);
    expect([isStale(now - 2 * H, now), isStale(now - 2 * H - 1, now)]).toEqual([false, true]);
    expect(scheduleLabel('0 * * * *')).toBe('매시 정각');
    expect(regionLabel(['asia-northeast3', 'xx-1'])).toBe('서울(asia-northeast3), xx-1');
    expect([recentFrom('2027-01-03', false, 7), recentFrom('2027-01-03', true, 7)]).toEqual(['2026-12-27', '2026-12-28']);
    expect(approxWon(0.03, rateOf(null))).toBe('약 44원');
    expect(rateOf({ months: { a: { month: '2026-11', rate: 1400 }, b: { month: '2026-12', rate: 1500 } } })).toEqual({ krw: 1500, fromBilling: true });
  });
});

describe('사용량 화면', () => {
  let subs; let source; let overlay; let node; let panel;
  beforeEach(() => {
    document.body.innerHTML = '<div id="n"></div><div id="o"></div>';
    subs = {};
    source = {
      watchAdminDoc: vi.fn((name, ok, bad) => { subs[name] = { ok, bad, stop: vi.fn() }; return subs[name].stop; }),
      fetchUsageDay: vi.fn(async () => usage()),
      fetchUsageDays: vi.fn(async () => []),
    };
    overlay = document.getElementById('o'); node = document.getElementById('n');
    panel = createUsagePanel({ overlay, source, closeOverlay: () => { overlay.innerHTML = ''; } });
    panel.mount(node);
  });
  const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
  const pick = (v) => { $('usage-pick').value = v; $('usage-pick').dispatchEvent(new Event('change', { bubbles: true })); };

  it('불러오는 중, 아직 없음, 오류, 정상을 구분한다', () => {
    expect(node.textContent).toContain('불러오는 중');
    subs.usage.ok(null); expect($('usage-empty').textContent).toContain('다음 정각');
    subs.usage.bad(new Error('offline')); expect(node.textContent).toContain('불러오지 못했어요');
    subs.usage.ok(usage()); expect($('usage-fs-reads').textContent).toContain('100 / 5만');
  });
  it('앱이 화면을 다시 그려도 새로 구독하지 않고 보던 탭을 지킨다', () => {
    subs.usage.ok(usage()); $('usage-tab-month').click();
    document.body.insertAdjacentHTML('beforeend', '<div id="n2"></div>'); node.remove();
    panel.mount(document.getElementById('n2'));
    expect(source.watchAdminDoc).toHaveBeenCalledTimes(3);
    expect($('usage-month')).toBeTruthy();
  });
  it('떠나면 구독을 모두 끊고 팝업도 닫는다', () => {
    subs.usage.ok(usage()); $('usage-fs-reads').click();
    panel.unmount(); panel.unmount();
    expect(Object.values(subs).map((s) => s.stop.mock.calls.length)).toEqual([1, 1, 1]);
    expect(overlay.innerHTML).toBe('');
  });
  it('팝업은 새 값이 오면 바뀌고, 닫은 뒤에는 다시 뜨지 않는다', () => {
    subs.usage.ok(usage()); $('usage-fs-reads').click();
    subs.usage.ok(usage({ firestore: { ...usage().firestore, reads: 200 } }));
    expect($('usage-detail-value').textContent).toBe('200 / 5만');
    overlay.innerHTML = '<p>다른 창</p>';
    subs.usage.ok(usage());
    expect(overlay.innerHTML).toBe('<p>다른 창</p>');
  });
  it('지난 7일은 앱 파일 팝업을 열 때만 읽는다', async () => {
    subs.usage.ok(usage()); $('usage-fs-reads').click();
    expect(source.fetchUsageDays).not.toHaveBeenCalled();
    $('usage-ho-today').click();
    expect(source.fetchUsageDays).toHaveBeenCalledWith('2026-12-15', '2026-12-22', false);
    await tick(); expect($('usage-detail').textContent).not.toContain('불러오는 중');
  });
  it('날짜를 빨리 바꾸면 늦게 온 앞 날짜는 버린다', async () => {
    const wait = {};
    source.fetchUsageDay = vi.fn((d) => new Promise((r) => { wait[d] = r; }));
    subs.usage.ok(usage()); subs.usageHistory.ok({ days: ['2026-12-21', '2026-12-20'] });
    pick('2026-12-21'); pick('2026-12-20');
    wait['2026-12-20'](usage({ firestore: { ...usage().firestore, reads: 20 } })); await tick();
    wait['2026-12-21'](usage({ firestore: { ...usage().firestore, reads: 21 } })); await tick();
    expect($('usage-fs-reads').textContent).toContain('20 / 5만');
  });
  it('지난 기록을 못 읽으면 오류를 알리고 지금으로 돌아올 수 있다', async () => {
    source.fetchUsageDay = vi.fn(async () => { throw new Error('x'); });
    subs.usage.ok(usage()); subs.usageHistory.ok({ days: ['2026-12-21'] });
    pick('2026-12-21'); await tick(); expect(node.textContent).toContain('불러오지 못했어요');
    pick(''); expect($('usage-fs-reads')).toBeTruthy();
  });
});

describe('앱 관리자 화면', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, `file://${process.cwd()}/test/`), 'utf8');
  it('관리자가 아니게 되면 화면을 닫고, 사용량을 떠나면 구독을 끊는다', () => {
    const main = read('src/main.js');
    expect(main).toMatch(/state\.view\?\.type === 'admin' && !state\.admin\) state\.view = null/);
    expect(main).toMatch(/if \(!usageOpen\(\)\) usagePanel\.unmount\(\)/);
  });
  it('서버 규칙은 관리자에게 읽기만 연다', () => {
    const admin = read('firestore.rules').split('\n').filter((l) => /isAdmin\(\);/.test(l));
    expect(admin.length).toBe(2);
    expect(admin.every((l) => l.trim() === 'allow read: if isAdmin();')).toBe(true);
  });
  it('공개 저장소에 결제 계정 번호나 유통기한 앱 값이 섞이지 않는다', () => {
    for (const f of ['functions/usage-core.js', 'functions/billing-core.js', 'src/lib/usage.js', 'src/lib/billing.js', 'src/lib/usagePanel.js', 'test/usageCore.test.js', 'test/billingCore.test.js']) {
      const text = read(f).replaceAll('AAAAAA_BBBBBB_CCCCCC', ''); // 시험용 가짜 번호
      expect(text).not.toMatch(/yamung-expiry\b|[0-9A-F]{6}[-_][0-9A-F]{6}[-_][0-9A-F]{6}/);
    }
  });
});

describe('사용량 화면: 위쪽 안내 줄', () => {
  const at = Date.UTC(2026, 11, 26, 9, 0);
  const RESET = '다시 채워져요';
  const lines = (opts) => { const d = document.createElement('div'); d.innerHTML = bodyHtml({ collectedAt: at }, { now: at, ...opts }); return [...d.querySelectorAll('.usage-top')].map((x) => x.textContent); };
  it('지금 보기는 어느 탭에서나 하루 한도 안내 바로 아래에 "현재: 날짜 기준"이 온다', () => {
    ['day', 'month', 'bill'].forEach((tab) => {
      const [reset, collected, ...rest] = lines({ tab, billing: { status: 'ok', checkedAt: at } });
      expect(reset).toBe('하루 한도는 한국 시간 오후 5시(여름엔 4시)에 다시 채워져요.');
      expect(collected).toMatch(/^현재: .+ 기준 · 매시 정각에 새로 모아요\.$/);
      expect(rest).toEqual([]);
    });
  });
  it('하루 한도 안내는 한 번만 나온다', () => { expect(bodyHtml({ collectedAt: at }, { now: at }).split('하루 한도는').length).toBe(2); });
  it('지난 기록(날짜, 달)에는 하루 한도 안내와 "현재"가 없다', () => {
    [{ past: true }, { past: true, monthDays: [] }].forEach((o) => {
      const l = lines(o);
      expect(l.length).toBe(1);
      expect(l[0]).toMatch(/^지난 기록 · /);
      expect(l[0]).not.toContain(RESET);
    });
  });
});
