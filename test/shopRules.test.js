import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { cleanRuleEdits, deletedRules, mergeRules, readShopRule, readWords } from '../src/lib/shopRules.js';
import { guessFromForm, useRules } from '../src/lib/shops.js';
import { parseCoupon } from '../src/lib/ocrParse.js';
import { ruleRowsHtml, ruleFormHtml } from '../src/lib/rulesPanel.js';
import { currentRules, keepRules } from '../src/lib/ruleStore.js';
import { readShopRules } from '../scripts/fetch-shop-rules.mjs';
import { clearLocalData, setSetting } from '../src/lib/db.js';

const shop = (o) => ({ category: 'cafe', also: [], items: [], ...o });
const text = (t) => { const { issuer, category } = parseCoupon(t); return { issuer, category }; };
afterEach(() => useRules({}));

describe('고친 기준 적용', () => {
  it('업체를 더하면 사진 글자와 직접 적기에서 찾는다', () => {
    expect(guessFromForm({ issuer: '나나베이커리' })).toBe('dessert'); // 상품 낱말(베이커리)
    useRules({ 'shop:나나상회': shop({ category: 'store', also: ['나나마켓'], items: ['나나김밥'] }) });
    expect(text('나나상회\n선물')).toEqual({ issuer: '나나상회', category: 'store' });
    expect(text('나나마켓 5천원권')).toEqual({ issuer: '나나상회', category: 'store' });
    expect(text('나나김밥 세트')).toEqual({ issuer: '나나상회', category: 'store' });
    expect(guessFromForm({ issuer: '나나상회' })).toBe('store');
  });
  it('짧은 이름은 따로 떨어져 있을 때만 맞고, 기호가 있어도 된다', () => {
    useRules({ 'shop:나나': shop({ also: ['A+B'] }) });
    expect(text('나나 쿠폰').issuer).toBe('나나');
    expect(text('바나나맛').issuer).toBe('');
    expect(text('A+B 매장').issuer).toBe('나나');
  });
  it('있던 업체의 카테고리를 바꾸고 지운다', () => {
    useRules({ 'shop:CU': shop({ category: 'giftcard' }) });
    expect(text('CU 모바일 상품권 5,000원').category).toBe('giftcard');
    expect(guessFromForm({ issuer: 'CU' })).toBe('giftcard');
    useRules({ 'shop:CU': { deleted: true } });
    expect(guessFromForm({ issuer: 'CU' })).toBe('');
    expect(guessFromForm({ issuer: 'GS25' })).toBe('store');
    useRules({});
    expect(guessFromForm({ issuer: 'CU' })).toBe('store');
  });
  it('상품권으로 넣을 이름에 업체를 넣고 빼면 그 업체의 금액권만 바뀐다', () => {
    useRules({ pure: { words: ['비비큐', 'CU'] } });
    expect(text('이마트 5만원 상품권').category).toBe('beauty');
    expect(text('모바일 상품권 3만원\n교환처   BBQ').category).toBe('giftcard'); // 다른 표기로 적어도 같은 업체
    expect(text('BBQ 2만원권').category).toBe('giftcard');
    expect(text('BBQ 황금올리브').category).toBe('chicken');
    expect(text('CU 5천원권').category).toBe('giftcard');
    expect(guessFromForm({ issuer: 'CU' })).toBe('store');
    expect(text('이마트24 5천원권').category).toBe('store');
  });
  it('항상 상품권인 이름을 바꾼다', () => {
    useRules({ pure: { words: ['나나페이', '백화점'] } });
    expect(text('나나페이 1만원 상품권\n교환처   CU').category).toBe('giftcard');
    expect(text('온누리 상품권\n교환처   CU').category).toBe('store');
    expect(text('롯데백화점 10만원권\n교환처   CU').category).toBe('giftcard');
    useRules({ pure: { words: [] } });
    expect(text('롯데백화점 10만원권\n교환처   CU').category).toBe('store');
  });
  it('상품 낱말을 바꾼다', () => {
    useRules({ 'kind:dessert': { words: ['약과'] } });
    expect(guessFromForm({ productName: '수제 약과' })).toBe('dessert');
    expect(guessFromForm({ productName: '치즈케이크' })).toBe('');
  });
});

describe('기준 목록', () => {
  it('고친 것, 더한 것, 지운 것을 구별한다', () => {
    const edits = { 'shop:CU': shop({ category: 'giftcard' }), 'shop:나나상회': shop(), 'shop:GS25': { deleted: true } };
    const by = Object.fromEntries(mergeRules(edits).map((r) => [r.key, r]));
    expect(by['shop:CU']).toMatchObject({ state: 'edited', name: 'CU', category: 'giftcard' });
    expect(by['shop:나나상회']).toMatchObject({ state: 'added' });
    expect(by['shop:이마트']).toMatchObject({ state: 'base', category: 'beauty' });
    expect(by.pure.words).toEqual(expect.arrayContaining(['문화', '이마트', '홈플러스', '롯데마트', '코스트코']));
    expect(by['shop:GS25']).toBeUndefined();
    expect(deletedRules(edits)).toEqual([{ key: 'shop:GS25', name: 'GS25' }]);
    expect(by['shop:버거킹'].items).toContain('와퍼');
  });
  it('망가진 값은 버린다', () => {
    expect(cleanRuleEdits(null)).toEqual({});
    expect(cleanRuleEdits([1])).toEqual({});
    expect(cleanRuleEdits({ 'shop:가': shop(), 'shop:나나': shop({ category: '없는것' }), 엉뚱: { words: [] }, 'kind:없음': { words: ['가나'] }, pure: { words: ['가', '문화', 3] }, 'kind:cafe': { deleted: true }, 'shop:없던것': { deleted: true } })).toEqual({ pure: { words: ['문화'] } });
  });
});

describe('적은 것 확인', () => {
  const rules = mergeRules({});
  const form = (o) => ({ name: '나나상회', category: 'store', also: '', items: '', ...o });
  it('줄바꿈과 쉼표로 나누고 겹친 것과 빈칸을 뺀다', () => {
    expect(readShopRule(form({ also: ' 나나마켓, 나나마트\n나나마켓\n\n나나상회', items: '나나김밥' }), { rules }))
      .toEqual({ key: 'shop:나나상회', item: { category: 'store', also: ['나나마켓', '나나마트'], items: ['나나김밥'] } });
  });
  it.each([
    [{ name: '' }, /이름/], [{ name: '가' }, /두 글자/], [{ name: '가'.repeat(21) }, /20자/], [{ name: '이 마트' }, /이마트/], [{ also: '씨유' }, /CU/], [{ also: '가' }, /두 글자/], [{ category: '' }, /카테고리/], [{ category: 'x' }, /카테고리/],
  ])('%j', (o, want) => expect(readShopRule(form(o), { rules }).error).toMatch(want));
  it('고칠 때는 자기 이름과 겹쳐도 된다', () => expect(readShopRule(form({ name: 'CU', also: '씨유' }), { rules, key: 'shop:CU' }).item.also).toEqual(['씨유']));
  it('있던 업체를 그대로 저장하면 처음과 같은 값이다', () => {
    for (const r of rules.filter((x) => x.key.startsWith('shop:'))) {
      const out = readShopRule({ name: r.name, category: r.category, also: r.also.join('\n'), items: r.items.join('\n') }, { rules, key: r.key });
      expect(out).toEqual({ key: r.key, item: { category: r.category, also: r.also, items: r.items } });
    }
  });
  it('낱말 목록', () => {
    expect(readWords('문화\n온누리, 문화', { rules, key: 'pure' })).toEqual({ item: { words: ['문화', '온누리'] } });
    expect(readWords('', { rules, key: 'pure' })).toEqual({ item: { words: [] } });
    expect(readWords('치킨', { rules, key: 'kind:cafe' }).error).toMatch(/치킨/);
    expect(readWords('latte', { rules, key: 'kind:cafe' }).error).toMatch(/한글/);
  });
});

describe('이 폰이 쓸 기준', () => {
  beforeEach(clearLocalData);
  const mine = { 'shop:나나상회': shop() };
  const shipped = { updatedAt: 1000, items: { 'shop:CU': shop({ category: 'giftcard' }) } };
  it('폰에 남은 것이 없으면 앱에 넣어 온 기준', async () => expect(await currentRules(shipped)).toEqual(shipped.items));
  it('관리자가 앱이 나온 뒤에 고친 것은 폰의 기준이 이긴다', async () => {
    await keepRules(mine, 2000);
    expect(await currentRules(shipped)).toEqual(mine);
  });
  it('더 나중 기준을 담은 앱으로 업데이트하면 앱의 기준이 이긴다', async () => {
    await keepRules(mine, 999);
    expect(await currentRules(shipped)).toEqual(shipped.items);
    await setSetting('shopRules', { items: mine, version: '0.33.0' }); // v0.33.0이 남긴 모양
    expect(await currentRules(shipped)).toEqual(shipped.items);
  });
  it('기준 파일이 비었거나 깨졌으면 처음 기준', async () => {
    expect(await currentRules({ updatedAt: 0, items: {} })).toEqual({});
    expect(await currentRules({})).toEqual({});
  });
});

describe('배포할 때 기준 담기', () => {
  const answer = (status, body) => async () => ({ ok: status === 200, status, json: async () => body });
  const doc = { updateTime: 'x', fields: { updatedAt: { timestampValue: '2026-12-23T02:00:00.123456Z' }, items: { mapValue: { fields: {
    'shop:CU': { mapValue: { fields: { category: { stringValue: 'giftcard' }, voucher: { booleanValue: true }, also: { arrayValue: { values: [{ stringValue: '씨유' }] } }, items: { arrayValue: {} } } } },
    'shop:GS25': { mapValue: { fields: { deleted: { booleanValue: true } } } },
    엉뚱: { stringValue: 'x' },
  } } } } };
  it('서버 문서를 앱이 쓰는 모양으로 바꾼다', async () => {
    expect(await readShopRules('t', answer(200, doc))).toEqual({ updatedAt: Date.parse('2026-12-23T02:00:00.123Z'), items: {
      'shop:CU': { category: 'giftcard', also: ['씨유'], items: [] }, 'shop:GS25': { deleted: true },
    } });
  });
  it('고친 것이 없으면 비어 있고, 못 읽으면 배포를 멈춘다', async () => {
    expect(await readShopRules('t', answer(404))).toEqual({ updatedAt: 0, items: {} });
    await expect(readShopRules('t', answer(403))).rejects.toThrow('403');
  });
  it('저장소에 있는 파일은 비어 있고, 배포는 빌드보다 먼저 기준을 받는다', () => {
    expect(JSON.parse(readFileSync('src/shop-rules.json', 'utf8'))).toEqual({ updatedAt: 0, items: {} });
    const hosting = readFileSync('.github/workflows/deploy.yml', 'utf8').split('  hosting:')[1];
    expect(hosting.indexOf('scripts/fetch-shop-rules.mjs')).toBeGreaterThan(0);
    expect(hosting.indexOf('scripts/fetch-shop-rules.mjs')).toBeLessThan(hosting.indexOf('npm run build'));
  });
  it('쿠폰을 넣을 때는 서버에서 기준을 읽지 않는다', () => {
    const main = readFileSync('src/main.js', 'utf8');
    expect(main.match(/fetchShopRules/g)).toHaveLength(1); // 앱 관리자의 분류 기준 탭에서만
  });
});

describe('화면', () => {
  it('목록에 업체와 카테고리, 고친 표시, 지운 업체가 나온다', () => {
    const html = ruleRowsHtml({ 'shop:CU': shop({ category: 'giftcard' }), 'shop:나나상회': shop(), 'shop:GS25': { deleted: true } });
    expect(html).toMatch(/data-key="shop:CU"[^]*?CU[^]*?고침/);
    expect(html).toMatch(/data-key="shop:나나상회"[^]*?추가함/);
    expect(html).toMatch(/data-action="rule-restore" data-key="shop:GS25"/);
    expect(html).not.toMatch(/data-action="rule-edit" data-key="shop:GS25"/);
    expect(html).toMatch(/처음 기준으로 되돌리기/);
    expect(ruleRowsHtml({})).not.toMatch(/처음 기준으로 되돌리기|지운 업체/);
  });
  it('업체 이름과 항목 이름은 두껍게, 항목마다 줄을 바꾼다', () => {
    const html = ruleRowsHtml({ 'shop:이마트': shop({ category: 'beauty', also: ['E마트'], items: ['피코크'] }) });
    const row = html.match(/<li[^>]*data-key="shop:이마트"[^]*?<\/li>/)[0];
    expect(row).toMatch(/<b>이마트<\/b>/);
    expect(row.match(/<span class="sub">[^]*?<\/span>/g)).toEqual(['<span class="sub"><b>다른 표기:</b> E마트</span>', '<span class="sub"><b>상품:</b> 피코크</span>']);
  });
  it('1번이 먼저라는 말은 1번 설명에 한 번만', () => {
    const html = ruleRowsHtml({});
    expect(html.match(/1번이 먼저/g)).toHaveLength(1);
    expect(html.match(/<li[^>]*data-key="shop:이마트"[^]*?<\/li>/)[0]).not.toMatch(/class="sub"/);
  });
  it('업체 창에 상품권 체크가 없다', () => expect(ruleFormHtml(null)).not.toMatch(/checkbox|voucher/));
  it('상품권으로 넣을 이름에는 제목 없이 낱말만', () => {
    const row = ruleRowsHtml({}).match(/<li[^>]*data-key="pure"[^]*?<\/li>/)[0];
    expect(row).not.toMatch(/<b>/);
    expect(row).toMatch(/>백화점, 신세계/);
  });
  it('적은 글자를 그대로 태그로 쓰지 않는다', () => {
    const bad = '<img src=x>"나나';
    const edits = { [`shop:${bad}`]: shop({ also: [bad + '2'] }) };
    expect(ruleRowsHtml(edits)).not.toMatch(/<img/);
    expect(ruleFormHtml(mergeRules(edits).at(-1))).not.toMatch(/<img/);
  });
});

describe('서버 규칙', () => {
  it('분류 기준은 허용된 계정이 읽고 관리자만 쓴다', () => {
    const rules = readFileSync('firestore.rules', 'utf8');
    const block = rules.slice(rules.indexOf('match /shopRules/edits'));
    expect(block).toMatch(/^match \/shopRules\/edits \{\s+allow get: if allowed\(\);\s+allow create, update: if isAdmin\(\)/);
  });
});
