import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanRuleEdits, deletedRules, mergeRules, readShopRule, readWords } from '../src/lib/shopRules.js';
import { guessFromForm, useRules } from '../src/lib/shops.js';
import { parseCoupon } from '../src/lib/ocrParse.js';
import { ruleRowsHtml, ruleFormHtml } from '../src/lib/rulesPanel.js';
import { refreshRules, savedRules, keepRules } from '../src/lib/ruleStore.js';
import { clearLocalData } from '../src/lib/db.js';

const shop = (o) => ({ category: 'cafe', also: [], items: [], voucher: false, ...o });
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
  it('금액권이면 상품권으로 볼지 업체마다 정한다', () => {
    useRules({ 'shop:이마트': shop({ category: 'beauty' }), 'shop:올리브영': shop({ category: 'beauty', voucher: true }) });
    expect(text('이마트 5만원 상품권').category).toBe('beauty');
    expect(text('올리브영 5만원 상품권').category).toBe('giftcard');
    expect(text('올리브영 핸드크림').category).toBe('beauty');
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
    expect(by['shop:이마트']).toMatchObject({ state: 'base', voucher: true });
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
    expect(readShopRule(form({ also: ' 나나마켓, 나나마트\n나나마켓\n\n나나상회', items: '나나김밥', voucher: 'on' }), { rules }))
      .toEqual({ key: 'shop:나나상회', item: { category: 'store', also: ['나나마켓', '나나마트'], items: ['나나김밥'], voucher: true } });
  });
  it.each([
    [{ name: '' }, /이름/], [{ name: '가' }, /두 글자/], [{ name: '가'.repeat(21) }, /20자/], [{ name: '이 마트' }, /이마트/], [{ also: '씨유' }, /CU/], [{ also: '가' }, /두 글자/], [{ category: '' }, /카테고리/], [{ category: 'x' }, /카테고리/],
  ])('%j', (o, want) => expect(readShopRule(form(o), { rules }).error).toMatch(want));
  it('고칠 때는 자기 이름과 겹쳐도 된다', () => expect(readShopRule(form({ name: 'CU', also: '씨유' }), { rules, key: 'shop:CU' }).item.also).toEqual(['씨유']));
  it('있던 업체를 그대로 저장하면 처음과 같은 값이다', () => {
    for (const r of rules.filter((x) => x.key.startsWith('shop:'))) {
      const out = readShopRule({ name: r.name, category: r.category, also: r.also.join('\n'), items: r.items.join('\n'), voucher: r.voucher ? 'on' : undefined }, { rules, key: r.key });
      expect(out).toEqual({ key: r.key, item: { category: r.category, also: r.also, items: r.items, voucher: r.voucher } });
    }
  });
  it('낱말 목록', () => {
    expect(readWords('문화\n온누리, 문화', { rules, key: 'pure' })).toEqual({ item: { words: ['문화', '온누리'] } });
    expect(readWords('', { rules, key: 'pure' })).toEqual({ item: { words: [] } });
    expect(readWords('치킨', { rules, key: 'kind:cafe' }).error).toMatch(/치킨/);
    expect(readWords('latte', { rules, key: 'kind:cafe' }).error).toMatch(/한글/);
  });
});

describe('기준 받기', () => {
  beforeEach(clearLocalData);
  const items = { 'shop:나나상회': shop() };
  it('앱 버전마다 한 번만 서버를 읽고, 관리 화면에서는 바로 읽는다', async () => {
    const ask = vi.fn(async () => items);
    expect(await refreshRules(ask, { version: '1.0.0' })).toEqual(items);
    expect(await refreshRules(ask, { version: '1.0.0' })).toEqual(items);
    expect(ask).toHaveBeenCalledTimes(1);
    await refreshRules(ask, { version: '1.0.1' });
    await refreshRules(ask, { version: '1.0.1' });
    expect(ask).toHaveBeenCalledTimes(2);
    await refreshRules(ask, { version: '1.0.1', force: true });
    expect(ask).toHaveBeenCalledTimes(3);
  });
  it('못 받으면 폰에 남은 것을 쓰고 다음에 다시 받는다', async () => {
    const fail = vi.fn(async () => { throw new Error('offline'); });
    expect(await refreshRules(fail, { version: '1.0.0' })).toEqual({});
    await keepRules(items, '1.0.0');
    expect(await refreshRules(fail, { version: '1.0.1' })).toEqual(items);
    expect(await savedRules()).toEqual(items);
    expect(await refreshRules(async () => ({}), { version: '1.0.1' })).toEqual({});
  });
  it('관리 화면에서 못 받으면 오류를 알린다', async () => {
    await expect(refreshRules(async () => { throw new Error('offline'); }, { version: '1.0.0', force: true })).rejects.toThrow('offline');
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
