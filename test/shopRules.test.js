import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { changedRules, cleanRuleEdits, mergeRules, readGiftRule, readNewWords, readShopRule, readWords } from '../src/lib/shopRules.js';
import { guessFromForm, useRules } from '../src/lib/shops.js';
import { parseCoupon } from '../src/lib/ocrParse.js';
import { ruleRowsHtml, ruleFormHtml } from '../src/lib/rulesPanel.js';
import { currentRules, keepRules } from '../src/lib/ruleStore.js';
import { readShopRules } from '../scripts/fetch-shop-rules.mjs';
import { clearLocalData, setSetting } from '../src/lib/db.js';

const shop = (o) => ({ category: 'cafe', also: [], items: [], ...o });
const gifts = (edits) => Object.fromEntries(mergeRules(edits).filter((r) => r.key.startsWith('gift:')).map((r) => [r.gift, r.also]));
// 상품권 목록을 이 이름들로만 채운 기준
const only = (...names) => cleanRuleEdits({ pure: { words: names, merged: true } });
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
    useRules({ 'shop:CU': shop({ category: 'etc' }) });
    expect(text('CU 모바일 상품권 5,000원').category).toBe('etc');
    expect(guessFromForm({ issuer: 'CU' })).toBe('etc');
    useRules({ 'shop:CU': { deleted: true } });
    expect(guessFromForm({ issuer: 'CU' })).toBe('');
    expect(guessFromForm({ issuer: 'GS25' })).toBe('store');
    useRules({});
    expect(guessFromForm({ issuer: 'CU' })).toBe('store');
  });
  it('상품권으로 넣을 이름에 업체를 넣고 빼면 그 업체의 금액권만 바뀐다', () => {
    useRules(only('비비큐', 'CU'));
    expect(text('이마트 5만원 상품권').category).toBe('beauty');
    expect(text('모바일 상품권 3만원\n교환처   BBQ').category).toBe('giftcard'); // 다른 표기로 적어도 같은 업체
    expect(text('BBQ 2만원권').category).toBe('giftcard');
    expect(text('BBQ 황금올리브').category).toBe('chicken');
    expect(text('CU 5천원권').category).toBe('giftcard');
    expect(guessFromForm({ issuer: 'CU' })).toBe('store');
    expect(text('이마트24 5천원권').category).toBe('store');
  });
  it('항상 상품권인 이름을 바꾼다', () => {
    useRules(only('나나페이', '백화점'));
    expect(text('나나페이 1만원 상품권\n교환처   CU').category).toBe('giftcard');
    expect(text('온누리 상품권\n교환처   CU').category).toBe('store');
    expect(text('롯데백화점 10만원권\n교환처   CU').category).toBe('giftcard');
    useRules(only());
    expect(text('롯데백화점 10만원권\n교환처   CU').category).toBe('store');
  });
  it('컬쳐랜드와 해피머니는 1번 목록에서 넣고 뺀다', () => {
    expect(text('컬처랜드\n5만원')).toEqual({ issuer: '컬쳐랜드', category: 'giftcard' });
    expect(guessFromForm({ issuer: '해피머니' })).toBe('giftcard');
    useRules(only('컬쳐랜드'));
    expect(guessFromForm({ issuer: '컬쳐랜드' })).toBe('giftcard');
    expect(guessFromForm({ issuer: '해피머니' })).toBe('');
    useRules({ 'shop:해피머니': shop({ category: 'movie' }) }); // 업체로 더하면 업체 카테고리, 상품권만 상품권
    expect(guessFromForm({ issuer: '해피머니' })).toBe('movie');
    expect(guessFromForm({ issuer: '해피머니', productName: '3만원권' })).toBe('giftcard');
  });
  it('상품권을 하나씩 더하고, 고치고, 지운다', () => {
    useRules({ 'gift:나나페이': { also: ['나나머니'] }, 'gift:온누리': { deleted: true }, 'gift:해피머니': { also: ['해피캐시'] } });
    expect(text('나나머니 1만원 상품권\n교환처   CU').category).toBe('giftcard');
    expect(text('해피캐시 상품권\n교환처   CU').category).toBe('giftcard');
    expect(text('온누리 상품권\n교환처   CU').category).toBe('store');
    expect(text('문화상품권 1만원\n교환처   CU').category).toBe('giftcard');
  });
  it('상품 낱말 줄을 더하고 지운다', () => {
    useRules({ 'kind:etc': { words: ['우산'] }, 'kind:pizza': { deleted: true } });
    expect(guessFromForm({ productName: '접이식 우산' })).toBe('etc');
    expect(guessFromForm({ productName: '불고기피자' })).toBe('');
  });
  it('상품 낱말을 바꾼다', () => {
    useRules({ 'kind:dessert': { words: ['약과'] } });
    expect(guessFromForm({ productName: '수제 약과' })).toBe('dessert');
    expect(guessFromForm({ productName: '치즈케이크' })).toBe('');
  });
});

describe('기준 목록', () => {
  it('고친 것, 더한 것, 지운 것을 구별한다', () => {
    const edits = { 'shop:CU': shop({ category: 'etc' }), 'shop:나나상회': shop(), 'shop:GS25': { deleted: true }, 'kind:pizza': { deleted: true }, 'kind:etc': { words: ['우산'] } };
    const by = Object.fromEntries(mergeRules(edits).map((r) => [r.key, r]));
    expect(by['shop:CU']).toMatchObject({ state: 'edited', name: 'CU', category: 'etc' });
    expect(by['kind:etc']).toEqual({ key: 'kind:etc', category: 'etc', words: ['우산'], state: 'added' });
    expect(by['kind:pizza']).toBeUndefined();
    expect(Object.values(by).filter((r) => r.category === 'giftcard')).toEqual([]);
    expect(by['shop:나나상회']).toMatchObject({ state: 'added' });
    expect(by['shop:이마트']).toMatchObject({ state: 'base', category: 'beauty' });
expect(gifts(edits)).toMatchObject({ 이마트: [], 홈플러스: [], 롯데마트: [], 코스트코: [], 컬쳐랜드: ['컬처랜드'], 해피머니: [], 문화상품권: ['문화'], 도서문화상품권: ['도서'], 지역화폐: ['지역', '사랑'] });
    expect(by['shop:GS25']).toBeUndefined();
    expect(by['shop:버거킹'].items).toContain('와퍼');
  });
  it('망가진 값은 버린다', () => {
    expect(cleanRuleEdits(null)).toEqual({});
    expect(cleanRuleEdits([1])).toEqual({});
    expect(cleanRuleEdits({ 'shop:가': shop(), 'shop:나나': shop({ category: '없는것' }), 엉뚱: { words: [] }, 'kind:없음': { words: ['가나'] }, 'gift:가': { also: [] }, 'gift:없던것': { deleted: true }, 'gift:나나페이': { also: ['가', '나나', 3] }, 'gift:신세계': { deleted: true }, 'kind:giftcard': { words: ['가나'] }, 'kind:etc': { deleted: true }, 'kind:cafe': { deleted: true }, 'shop:없던것': { deleted: true } }))
      .toEqual({ 'gift:나나페이': { also: ['나나'] }, 'gift:신세계': { deleted: true }, 'kind:cafe': { deleted: true } });
  });
  const OLD = ['백화점', '신세계', '신세계이마트', '이마트', '홈플러스', '롯데마트', '코스트코', '롯데', '현대', '갤러리아', 'AK플라자', '문화', '도서', '북앤라이프', '온누리', '지역', '사랑', '관광', '지역화폐', '컬쳐랜드', '컬처랜드', '해피머니', '문화상품권', '도서문화상품권'];
  const pure = (words, merged = true) => cleanRuleEdits({ pure: { words, merged } });
  it('한 칸에 적던 상품권 목록(v0.34.0)을 하나씩으로 옮긴다', () => {
    expect(pure(OLD)).toEqual({});
    expect(pure(OLD.filter((w) => w !== '신세계이마트'))).toEqual({}); // 이마트가 있으면 없어도 같다
    const now = pure([...OLD.filter((w) => !['온누리', '컬처랜드', '문화상품권'].includes(w)), '나나페이']);
    expect(now).toEqual({ 'gift:온누리': { deleted: true }, 'gift:컬쳐랜드': { also: [] }, 'gift:문화상품권': { deleted: true }, 'gift:문화': { also: [] }, 'gift:나나페이': { also: [] } });
    expect(cleanRuleEdits(now)).toEqual(now);
    // 옛 버전 앱이 다시 적은 목록이 남아 있어도 새로 고친 것이 이긴다
    expect(cleanRuleEdits({ pure: { words: OLD, merged: true }, 'gift:온누리': { deleted: true } })).toEqual({ 'gift:온누리': { deleted: true } });
  });
  it('예전에 상품권 카테고리로 고친 업체도 상품권으로 옮긴다', () => {
    const old = { 'shop:나나페이': shop({ category: 'giftcard', also: ['나나머니'] }), 'shop:CU': shop({ category: 'giftcard', also: ['씨유'], items: ['득템'] }), 'shop:해피머니': { deleted: true } };
    expect(cleanRuleEdits(old)).toEqual({ 'gift:해피머니': { deleted: true }, 'gift:나나페이': { also: [] }, 'gift:나나머니': { also: [] }, 'gift:CU': { also: [] }, 'gift:씨유': { also: [] }, 'shop:CU': shop({ category: 'store', also: ['씨유'], items: ['득템'] }) });
    expect(gifts(pure(['문화'], false))).toEqual({ 문화상품권: ['문화'], 컬쳐랜드: ['컬처랜드'], 해피머니: [], 도서문화상품권: [] });
    expect(gifts(cleanRuleEdits({ ...old, pure: { words: ['문화상품권'], merged: true } }))).toEqual({ 문화상품권: [] });
    expect(cleanRuleEdits({ 'shop:CU': shop() })).toEqual({ 'shop:CU': shop() });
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
    [{ name: '' }, /이름/], [{ name: '가' }, /두 글자/], [{ name: '가'.repeat(21) }, /20자/], [{ name: '이 마트' }, /이마트/], [{ also: '씨유' }, /CU/], [{ also: '가' }, /두 글자/], [{ category: '' }, /카테고리/], [{ category: 'x' }, /카테고리/], [{ category: 'giftcard' }, /1번/],
  ])('%j', (o, want) => expect(readShopRule(form(o), { rules }).error).toMatch(want));
  it('고칠 때는 자기 이름과 겹쳐도 된다', () => expect(readShopRule(form({ name: 'CU', also: '씨유' }), { rules, key: 'shop:CU' }).item.also).toEqual(['씨유']));
  it('있던 업체를 그대로 저장하면 처음과 같은 값이다', () => {
    for (const r of rules.filter((x) => x.key.startsWith('shop:'))) {
      const out = readShopRule({ name: r.name, category: r.category, also: r.also.join('\n'), items: r.items.join('\n') }, { rules, key: r.key });
      expect(out).toEqual({ key: r.key, item: { category: r.category, also: r.also, items: r.items } });
    }
  });
  it('낱말 목록', () => {
    expect(readWords('치킨', { rules, key: 'kind:cafe' }).error).toMatch(/치킨/);
    expect(readWords('latte', { rules, key: 'kind:cafe' }).error).toMatch(/한글/);
  });
  it('상품권 이름과 다른 표기', () => {
    const add = (name, also, key) => readGiftRule({ name, also }, { rules, key });
    expect(add(' 나나페이 ', '나나머니, 나나페이\n나나머니')).toEqual({ key: 'gift:나나페이', item: { also: ['나나머니'] } });
    expect(add('CU', '').item).toEqual({ also: [] }); // 업체 목록에 있어도 된다
    expect(add('컬쳐랜드', '컬처랜드', 'gift:컬쳐랜드')).toEqual({ key: 'gift:컬쳐랜드', item: { also: ['컬처랜드'] } });
    expect(add('', '').error).toMatch(/이름/);
    expect(add('가', '').error).toMatch(/두 글자/);
    expect(add('이 마트', '').error).toMatch(/이마트/);
    expect(add('나나페이', '컬처랜드').error).toMatch(/컬쳐랜드/);
  });
  it('상품 낱말 추가는 있던 줄에 더하고, 없으면 새 줄을 만든다', () => {
    const add = (category, words, r = rules) => readNewWords({ category, words }, { rules: r });
    expect(add('etc', '우산, 양산')).toEqual({ key: 'kind:etc', item: { words: ['우산', '양산'] } });
    expect(add('pizza', '도우, 피자')).toEqual({ key: 'kind:pizza', item: { words: ['피자', '도우'] } });
    expect(add('pizza', '도우', mergeRules({ 'kind:pizza': { deleted: true } }))).toEqual({ key: 'kind:pizza', item: { words: ['도우'] } });
    expect(add('', '우산').error).toMatch(/카테고리/);
    expect(add('giftcard', '우산').error).toMatch(/1번/);
    expect(add('etc', ' ').error).toMatch(/적어/);
    expect(add('pizza', '피자').error).toMatch(/이미/);
    expect(add('etc', '치킨').error).toMatch(/치킨/);
    expect(add('etc', 'abc').error).toMatch(/한글/);
  });
});

describe('이 폰이 쓸 기준', () => {
  beforeEach(clearLocalData);
  const mine = { 'shop:나나상회': shop() };
  const shipped = { updatedAt: 1000, items: { 'shop:CU': shop({ category: 'etc' }) } };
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
    'shop:CU': { mapValue: { fields: { category: { stringValue: 'etc' }, voucher: { booleanValue: true }, also: { arrayValue: { values: [{ stringValue: '씨유' }] } }, items: { arrayValue: {} } } } },
    'shop:GS25': { mapValue: { fields: { deleted: { booleanValue: true } } } },
    엉뚱: { stringValue: 'x' },
  } } } } };
  it('서버 문서를 앱이 쓰는 모양으로 바꾼다', async () => {
    expect(await readShopRules('t', answer(200, doc))).toEqual({ updatedAt: Date.parse('2026-12-23T02:00:00.123Z'), items: {
      'shop:CU': { category: 'etc', also: ['씨유'], items: [] }, 'shop:GS25': { deleted: true },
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
  it('목록에 업체와 카테고리, 고친 표시가 나온다', () => {
    const html = ruleRowsHtml({ 'shop:CU': shop({ category: 'etc' }), 'shop:나나상회': shop(), 'shop:GS25': { deleted: true } });
    expect(html).toMatch(/data-key="shop:CU"[^]*?CU[^]*?고침/);
    expect(html).toMatch(/data-key="shop:나나상회"[^]*?추가함/);
    expect(html).not.toMatch(/data-action="rule-edit" data-key="shop:GS25"/);
    expect(html).toMatch(/마지막 업데이트로 되돌리기/);
    expect(ruleRowsHtml({})).not.toMatch(/되돌리기/);
  });
  it('업데이트로 나간 기준과 같으면 고침 표시와 되돌리기가 없다', () => {
    const out = { 'shop:CU': shop({ category: 'etc' }), 'shop:나나상회': shop(), 'shop:GS25': { deleted: true } };
    expect(ruleRowsHtml(out, out)).not.toMatch(/고침|추가함|마지막 업데이트로 되돌리기/);
    expect(ruleRowsHtml({ ...out, 'shop:나나상회': shop({ category: 'meal' }) }, out)).toMatch(/나나상회[^]*?고침[^]*?마지막 업데이트로 되돌리기/);
    expect(ruleRowsHtml({}, out)).toMatch(/data-key="shop:CU"[^]*?고침[^]*?마지막 업데이트로 되돌리기/);
    expect(changedRules(out, out)).toEqual([]);
    expect(changedRules({ 'shop:CU': out['shop:CU'] }, out).sort()).toEqual(['shop:GS25', 'shop:나나상회']);
  });
  it('지운 것은 보이지 않고, 되돌리기만 나온다', () => {
    const html = ruleRowsHtml({ 'gift:온누리': { deleted: true }, 'shop:GS25': { deleted: true }, 'kind:pizza': { deleted: true } });
    expect(html).not.toMatch(/지운 |되살리기|온누리|GS25|kind:pizza/);
    expect(html).toMatch(/마지막 업데이트로 되돌리기/);
  });
  it('지운 채로 업데이트가 나간 뒤 다시 추가하면 추가함', () => {
    const html = ruleRowsHtml({ 'gift:온누리': { also: [] } }, { 'gift:온누리': { deleted: true } });
    expect(html).toMatch(/<b>온누리<\/b> <small class="rule-mark">추가함/);
  });
  it('언제 기준으로 돌아가는지 한 줄로 적는다', () => {
    const when = 'v0.34.0 · 2026.12.23 (수) 16:50';
    const line = (e) => ruleRowsHtml(e, {}, when).match(/<div class="section-footer">([^<]*v0\.34\.0[^<]*)<\/div>/g);
    expect(line({ 'shop:CU': shop() })).toEqual([`<div class="section-footer">되돌리면 ${when} 업데이트에 담긴 기준으로 돌아가요.</div>`]);
    expect(line({})).toEqual([`<div class="section-footer">지금 기준은 ${when} 업데이트에 담긴 그대로예요.</div>`]);
  });
  it('되돌리기 단추는 업데이트 뒤에 고친 기준의 창에만', () => {
    const cu = mergeRules({ 'shop:CU': shop() }).find((r) => r.key === 'shop:CU');
    expect(ruleFormHtml(cu, '', true)).toMatch(/data-r="undo">마지막 업데이트로 되돌리기</);
    expect(ruleFormHtml(cu)).not.toMatch(/data-r="undo"/);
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
  it('상품권은 1번에만 있고 업체와 상품 낱말에서는 고를 수 없다', () => {
    const html = ruleRowsHtml({});
    expect(html.match(/<div class="section-header">[^<]*상품권[^<]*<\/div>/g)).toEqual(['<div class="section-header">1. 상품권</div>']);
    for (const f of [ruleFormHtml(null), ruleFormHtml(null, 'words')]) expect(f).not.toMatch(/value="giftcard"/);
  });
  it('상품 낱말도 추가하고 지운다', () => {
    const edits = { 'kind:pizza': { deleted: true }, 'kind:etc': { words: ['우산'] } };
    const html = ruleRowsHtml(edits);
    expect(html).toMatch(/data-action="rule-add" data-kind="words"/);
    expect(html).toMatch(/data-key="kind:etc"[^]*?기타[^]*?추가함[^]*?우산/);
    expect(ruleFormHtml(null, 'words')).toMatch(/상품 낱말 추가[^]*name="category"[^]*name="words"/);
    const rules = mergeRules({});
    expect(ruleFormHtml(rules.find((r) => r.key === 'kind:cafe'))).toMatch(/data-r="del"/);
  });
  it('업체 창에 상품권 체크가 없다', () => expect(ruleFormHtml(null)).not.toMatch(/checkbox|voucher/));
  it('상품권도 이름마다 한 줄이고, 창에는 다른 표기만 있다', () => {
    const edits = { 'gift:나나페이': { also: ['나나머니'] }, 'gift:온누리': { deleted: true } };
    const html = ruleRowsHtml(edits);
    expect(html).toMatch(/1\. 상품권[^]*data-action="rule-add" data-kind="gift"[^]*data-key="gift:이마트"[^]*2\. 업체 이름/);
    expect(html.match(/<li[^>]*data-key="gift:나나페이"[^]*?<\/li>/)[0]).toMatch(/<b>나나페이<\/b> <small class="rule-mark">추가함<\/small><span class="sub"><b>다른 표기:<\/b> 나나머니</);
    const form = ruleFormHtml(mergeRules(edits).find((r) => r.key === 'gift:컬쳐랜드'));
    expect(form).toMatch(/al-title">컬쳐랜드<[^]*name="also"[^]*컬처랜드[^]*취소[^]*지우기[^]*저장/);
    expect(form).not.toMatch(/name="(?:category|items|name)"/);
    expect(ruleFormHtml(null, 'gift')).toMatch(/상품권 추가[^]*name="name"[^]*name="also"/);
    expect(ruleFormHtml(null, 'gift')).not.toMatch(/name="(?:category|items)"/);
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
