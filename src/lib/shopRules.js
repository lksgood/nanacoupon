// 분류 기준: 업체와 낱말의 목록. 앱에 든 기본 기준 위에 앱 관리자가 앱에서 고친 것을 겹친다.
// 서버에는 고친 것만 문서 하나(shopRules/edits)에 모아 둔다. 배포할 때 앱 파일로 담는다(ruleStore.js). 고치지 않은 기준은 앱을 업데이트하면 같이 바뀐다.
// 기준을 실제로 쓰는 곳은 shops.js(useRules).
import { categoryOf } from './categories.js';

// [가게 이름, 카테고리, 다른 표기, 앞뒤가 떨어져 있을 때만 맞는 짧은 표기]
const SHOPS = [
  ['스타벅스', 'cafe'], ['투썸플레이스', 'cafe', [], ['투썸']], ['이디야커피', 'cafe', ['이디야']],
  ['메가MGC커피', 'cafe', ['메가커피', '메가엠지씨커피']], ['컴포즈커피', 'cafe'], ['빽다방', 'cafe'], ['할리스', 'cafe'],
  ['커피빈', 'cafe', ['커피빈코리아'], ['커피빈']], ['폴바셋', 'cafe'], ['엔제리너스', 'cafe', ['엔젤리너스']], ['파스쿠찌', 'cafe'],
  ['탐앤탐스', 'cafe'], ['공차', 'cafe', [], ['공차']], ['더벤티', 'cafe'], ['매머드커피', 'cafe', ['매머드익스프레스']],
  ['바나프레소', 'cafe'], ['카페베네', 'cafe'], ['드롭탑', 'cafe'], ['쥬씨', 'cafe', [], ['쥬씨']], ['블루보틀', 'cafe'],
  ['파리바게뜨', 'dessert', ['파리바게트']], ['뚜레쥬르', 'dessert'], ['던킨', 'dessert', ['던킨도너츠', '던킨도넛'], ['던킨']],
  ['크리스피크림도넛', 'dessert', ['크리스피크림도너츠']], ['노티드', 'dessert', ['카페노티드'], ['노티드']], ['설빙', 'dessert', [], ['설빙']],
  ['성심당', 'dessert'], ['앤티앤스', 'dessert', ['앤티앤스프레즐']], ['파리크라상', 'dessert'],
  ['배스킨라빈스', 'icecream', ['베스킨라빈스'], ['배라']], ['나뚜루', 'icecream'], ['요거트아이스크림의정석', 'icecream', [], ['요아정']],
  ['버거킹', 'burger'], ['맥도날드', 'burger'], ['롯데리아', 'burger'], ['맘스터치', 'burger'], ['노브랜드버거', 'burger'],
  ['쉐이크쉑', 'burger', ['쉑쉑버거']], ['파이브가이즈', 'burger'], ['프랭크버거', 'burger'],
  ['BBQ', 'chicken', ['비비큐치킨'], ['비비큐']], ['BHC', 'chicken', ['비에이치씨'], ['BHC']], ['KFC', 'chicken', ['케이에프씨'], ['KFC']],
  ['교촌치킨', 'chicken', [], ['교촌']], ['굽네치킨', 'chicken', [], ['굽네']], ['네네치킨', 'chicken'], ['처갓집양념치킨', 'chicken', ['처갓집']],
  ['페리카나', 'chicken'], ['멕시카나', 'chicken'], ['푸라닭', 'chicken'], ['노랑통닭', 'chicken'], ['자담치킨', 'chicken'],
  ['60계치킨', 'chicken', [], ['60계']], ['지코바', 'chicken', ['지코바치킨']], ['호식이두마리치킨', 'chicken'], ['또래오래', 'chicken'],
  ['깐부치킨', 'chicken'], ['땅땅치킨', 'chicken'],
  ['도미노피자', 'pizza', [], ['도미노']], ['피자헛', 'pizza'], ['미스터피자', 'pizza'], ['파파존스', 'pizza'], ['피자알볼로', 'pizza'],
  ['반올림피자', 'pizza'], ['청년피자', 'pizza'], ['피자스쿨', 'pizza'],
  ['동대문엽기떡볶이', 'meal', ['엽기떡볶이'], ['엽떡']], ['신전떡볶이', 'meal'], ['죠스떡볶이', 'meal'], ['청년다방', 'meal'],
  ['명랑핫도그', 'meal'], ['써브웨이', 'meal', ['서브웨이']], ['이삭토스트', 'meal'], ['에그드랍', 'meal'], ['본죽', 'meal', ['본죽비빔밥'], ['본죽']],
  ['한솥도시락', 'meal', [], ['한솥']], ['김가네', 'meal'], ['바르다김선생', 'meal'], ['아웃백', 'meal', ['아웃백스테이크하우스']],
  ['빕스', 'meal', [], ['빕스', 'VIPS']], ['애슐리', 'meal', ['애슐리퀸즈']], ['매드포갈릭', 'meal'], ['쿠우쿠우', 'meal'],
  ['홍콩반점', 'meal'], ['역전우동', 'meal'], ['두찜', 'meal', [], ['두찜']],
  ['GS25', 'store', ['지에스25']], ['CU', 'store', [], ['씨유']], ['세븐일레븐', 'store', ['7ELEVEN']], ['이마트24', 'store'], ['미니스톱', 'store'],
  ['컬쳐랜드', 'giftcard', ['컬처랜드']], ['해피머니', 'giftcard'], ['문화상품권', 'giftcard'], ['도서문화상품권', 'giftcard'],
  ['CGV', 'movie', ['씨지브이'], ['CGV']], ['메가박스', 'movie'], ['롯데시네마', 'movie'], ['교보문고', 'movie'], ['예스24', 'movie', ['YES24']],
  ['영풍문고', 'movie'],
  ['올리브영', 'beauty'], ['이니스프리', 'beauty'], ['에뛰드', 'beauty'], ['토니모리', 'beauty'], ['아리따움', 'beauty'], ['네이처리퍼블릭', 'beauty'],
  ['다이소', 'beauty'], ['무신사', 'beauty'], ['이마트', 'beauty'], ['홈플러스', 'beauty'], ['롯데마트', 'beauty'], ['코스트코', 'beauty'],
];

// 그 업체에만 있는 상품 이름. 업체 이름이 없을 때 본다
const ITEMS = {
  버거킹: ['와퍼'], 맥도날드: ['빅맥', '맥스파이시', '맥너겟', '맥모닝', '맥플러리'], 맘스터치: ['싸이버거'],
  BBQ: ['황금올리브'], BHC: ['뿌링클'], 교촌치킨: ['허니콤보'],
  스타벅스: ['프라푸치노'], 배스킨라빈스: ['엄마는외계인', '싱글레귤러', '더블주니어'],
};

// 상품권이나 금액권이면 상품권으로 넣을 이름. 쓰는 가게를 알아도 상품권이다.
// 이마트처럼 업체 목록에도 있으면, 상품권만 상품권이고 다른 쿠폰은 업체의 카테고리를 따른다(2026-12-23 사용자 결정)
const GIFTS = [
  ['백화점'], ['신세계'], ['이마트'], ['홈플러스'], ['롯데마트'], ['코스트코'], ['롯데'], ['현대'], ['갤러리아'], ['AK플라자'],
  ['문화상품권', ['문화']], ['도서문화상품권', ['도서']], ['북앤라이프'], ['컬쳐랜드', ['컬처랜드']], ['해피머니'],
  ['온누리'], ['지역화폐', ['지역', '사랑']], ['관광'],
];
// 상품권 목록의 이름과 다른 표기 전체
export const giftWords = (rules) => rules.filter((r) => r.gift).flatMap((r) => [r.gift, ...r.also]);
// 상품권만 파는 업체. 업체 목록에는 보이지 않고, 상품권 목록에 이름이 있을 때만 업체로도 알아본다(이름만 있어도 상품권)
const GIFT_SHOPS = SHOPS.filter(([, category]) => category === 'giftcard').map(([name, , also = []]) => [name, ...also]);
export function giftShops(rules) {
  const taken = new Set(rules.filter((r) => r.name).flatMap((r) => [r.name, ...r.also]).map(compact));
  const gift = new Set(giftWords(rules).map(compact));
  return GIFT_SHOPS.map((names) => names.filter((w) => gift.has(compact(w)) && !taken.has(compact(w)))).filter((names) => names.length)
    .map(([name, ...also]) => ({ name, category: 'giftcard', also, items: [] }));
}

// 상품 종류. 우리말은 뒤에 오는 낱말이 본체라서(치킨버거는 버거) 가장 뒤에서 끝나는 것을 고른다
const KINDS = [
  ['cafe', ['아메리카노', '카페라떼', '카페라테', '라떼', '라테', '카푸치노', '에스프레소', '콜드브루', '마키아토', '카페모카', '밀크티', '버블티', '커피']],
  ['dessert', ['케이크', '케익', '도넛', '도너츠', '베이글', '크루아상', '크로와상', '마카롱', '와플', '식빵', '소금빵', '피자빵', '커피번', '쿠키', '빙수', '타르트', '베이커리']],
  ['icecream', ['아이스크림', '아이스크림케이크', '아이스크림케익', '하겐다즈', '젤라또']],
  ['burger', ['버거', '버거세트']],
  ['chicken', ['치킨', '통닭', '닭강정', '치킨너겟', '순살치킨']],
  ['pizza', ['피자']],
  ['meal', ['떡볶이', '김밥', '돈까스', '돈가스', '우동', '국밥', '비빔밥', '덮밥', '치킨마요', '도시락', '토스트', '핫도그', '짜장면', '짬뽕', '스테이크', '파스타', '마라탕', '족발', '보쌈']],
  ['store', ['편의점', '삼각김밥', '컵라면', '빼빼로', '바나나맛우유', '커피우유']],
  ['movie', ['영화', '관람권', '예매권']],
  ['beauty', ['립스틱', '핸드크림', '향수', '마스크팩', '선크림']],
];

export const compact = (s) => s.replace(/[^가-힣A-Za-z0-9]/g, '').toLowerCase();
export const SHOP_LIST = SHOPS.map(([name, category]) => ({ name, category }));

const base = new Map([
  ...GIFTS.map(([gift, also = []]) => [`gift:${gift}`, { key: `gift:${gift}`, gift, also }]),
  ...SHOPS.filter(([, category]) => category !== 'giftcard').map(([name, category, also = [], alone = []]) => [`shop:${name}`, {
    key: `shop:${name}`, name, category, also: [...new Set([...also, ...alone])].filter((w) => w !== name), items: ITEMS[name] || [],
  }]),
  ...KINDS.map(([category, words]) => [`kind:${category}`, { key: `kind:${category}`, category, words }]),
]);
// 앱에 든 이름 가운데 앞뒤가 떨어져 있을 때만 맞는 것과, 아무 데나 있어도 맞는 것. 관리자가 새로 적은 이름은 길이로 정한다
const ALONE = new Set(SHOPS.flatMap(([, , , alone = []]) => alone));
const ANYWHERE = new Set(SHOPS.flatMap(([name, , also = [], alone = []]) => [name, ...also].filter((w) => !alone.includes(w) && compact(w).length >= 3)));
export const needsGap = (w) => ALONE.has(w) || (!ANYWHERE.has(w) && (compact(w).length < 3 || /^[A-Za-z0-9]{1,4}$/.test(compact(w))));

const NAME_MAX = 20; const WORDS_MAX = 60;
const goodWord = (w) => typeof w === 'string' && compact(w).length >= 2 && w.length <= NAME_MAX;
const words = (list) => (Array.isArray(list) ? list.filter(goodWord).slice(0, WORDS_MAX) : []);

const isKind = (key) => key.startsWith('kind:') && key !== 'kind:giftcard' && !!categoryOf(key.slice(5));

// 서버나 폰에서 읽은 값에서 형식이 맞는 것만 남긴다. { 'shop:이름': { deleted } 또는 업체 기준, 'gift:상품권': { deleted } 또는 { also }, 'kind:카테고리': { deleted } 또는 { words } }
export function cleanRuleEdits(items) {
  const out = {};
  if (!items || typeof items !== 'object' || Array.isArray(items)) return out;
  const gift = [];
  for (const [key, it] of Object.entries(items)) {
    if (!it) continue;
    if (it.deleted === true) {
      if (base.has(key)) out[key] = { deleted: true };
    } else if (key.startsWith('gift:')) {
      if (goodWord(key.slice(5))) out[key] = { also: words(it.also) };
    } else if (!key.startsWith('shop:')) {
      if (isKind(key) && Array.isArray(it.words)) out[key] = { words: words(it.words) };
    } else if (goodWord(key.slice(5)) && categoryOf(it.category)) {
      const shop = { category: it.category, also: words(it.also), items: words(it.items) };
      if (shop.category === 'giftcard') {
        gift.push(key.slice(5), ...shop.also);
        if (base.has(key)) out[key] = { ...shop, category: base.get(key).category };
      } else out[key] = shop;
    }
  }
  return { ...moveGift(oldGiftWords(out, items, gift)), ...out };
}

// v0.34.0까지는 상품권 이름을 한 목록(pure)에 모았고, 그 전에는 상품권 카테고리인 업체가 따로 있었다(그 뒤에 저장한 목록에는 merged가 있다).
// 그때 고친 목록 전체를 돌려준다. 고친 적이 없으면 null
function oldGiftWords(out, items, gift) {
  const saved = Array.isArray(items.pure?.words) ? words(items.pure.words) : null;
  if (saved && items.pure.merged === true) return saved;
  const gone = GIFT_SHOPS.filter(([name]) => items[`shop:${name}`]?.deleted === true || out[`shop:${name}`]).flat();
  if (!saved && !gift.length && !gone.length) return null;
  return [...(saved || GIFTS.flatMap(([name, also = []]) => [name, ...also])), ...GIFT_SHOPS.flat(), ...gift].filter((w) => !gone.includes(w));
}
// 한 목록이던 것을 상품권 하나씩 고친 것으로 바꾼다
function moveGift(list) {
  const out = {};
  if (!list) return out;
  const left = new Map(list.map((w) => [compact(w), w]));
  if (left.has('이마트')) left.delete('신세계이마트'); // 이마트만 있어도 신세계 이마트 상품권을 알아본다
  for (const [name, all = []] of GIFTS) {
    const also = all.filter((w) => left.has(compact(w)));
    if (!left.has(compact(name))) { out[`gift:${name}`] = { deleted: true }; continue; }
    if (also.length < all.length) out[`gift:${name}`] = { also };
    [name, ...also].forEach((w) => left.delete(compact(w)));
  }
  for (const w of left.values()) out[`gift:${w}`] = { also: [] };
  return out;
}

// 지금 쓰는 기준 전체. state: base(처음 그대로), edited(고침), added(더함)
export function mergeRules(edits) {
  const out = [];
  for (const [key, rule] of base) if (!edits[key]?.deleted) out.push(edits[key] ? { ...rule, ...edits[key], state: 'edited' } : { ...rule, state: 'base' });
  for (const [key, it] of Object.entries(edits)) if (!base.has(key)) out.push({ key, ...(isKind(key) ? { category: key.slice(5) } : { [key.startsWith('gift:') ? 'gift' : 'name']: key.slice(5) }), ...it, state: 'added' });
  return out;
}
// 마지막 업데이트로 나간 기준(shipped)과 다른 것의 key
export const changedRules = (edits, shipped) => [...new Set([...Object.keys(edits), ...Object.keys(shipped)])].filter((k) => JSON.stringify(edits[k]) !== JSON.stringify(shipped[k]));
// 화면에 부르는 이름
export const ruleTitle = (r) => (r.key.startsWith('kind:') ? `${categoryOf(r.key.slice(5)).label} 상품 낱말` : r.key.slice(5));
export const deletedRules = (edits) => Object.keys(edits).filter((k) => edits[k].deleted).map((key) => ({ key, name: ruleTitle({ key }) }));

const split = (text) => [...new Map(String(text || '').split(/[\n,]/).map((w) => w.trim()).filter(Boolean).map((w) => [compact(w) || w, w])).values()];
function wordError(list) {
  if (list.length > WORDS_MAX) return `${WORDS_MAX}개까지 적을 수 있어요.`;
  const short = list.find((w) => compact(w).length < 2);
  if (short) return `두 글자 이상 적어 주세요: ${short}`;
  const long = list.find((w) => w.length > NAME_MAX);
  return long ? `한 이름은 ${NAME_MAX}자까지예요.` : '';
}

const categoryError = (key) => (key === 'giftcard' ? '상품권은 1번에 추가해 주세요.' : categoryOf(key) ? '' : '카테고리를 골라 주세요.');

// 업체 창에 적은 것. key가 없으면 새 업체. { key, item } 또는 { error }
export function readShopRule(form, { rules, key }) {
  const name = String(form.name || '').trim();
  if (!name) return { error: '업체 이름을 적어 주세요.' };
  const also = split(form.also).filter((w) => compact(w) !== compact(name));
  const items = split(form.items);
  const error = categoryError(form.category) || wordError([name]) || wordError(also) || wordError(items);
  if (error) return { error };
  const mine = [name, ...also].map(compact);
  for (const r of rules) {
    if (!r.name || r.key === key) continue;
    const taken = [r.name, ...r.also].find((w) => mine.includes(compact(w)));
    if (taken) return { error: `${r.name} 업체에 이미 있는 이름이에요: ${taken}` };
  }
  return { key: key || `shop:${name}`, item: { category: form.category, also, items } };
}

// 상품권 창에 적은 것. key가 없으면 새 상품권. { key, item } 또는 { error }
export function readGiftRule(form, { rules, key }) {
  const name = String(form.name || '').trim();
  if (!name) return { error: '상품권 이름을 적어 주세요.' };
  const also = split(form.also).filter((w) => compact(w) !== compact(name));
  const error = wordError([name]) || wordError(also);
  if (error) return { error };
  const mine = [name, ...also].map(compact);
  for (const r of rules) {
    const taken = r.gift && r.key !== key && [r.gift, ...r.also].find((w) => mine.includes(compact(w)));
    if (taken) return { error: `${r.gift} 상품권에 이미 있는 이름이에요: ${taken}` };
  }
  return { key: key || `gift:${name}`, item: { also } };
}

// 낱말 창에 적은 것. { item } 또는 { error }
export function readWords(text, { rules, key }) {
  const list = split(text);
  const error = wordError(list);
  if (error) return { error };
  if (list.some((w) => /[^가-힣\s]/.test(w))) return { error: '상품 낱말은 한글로만 적어 주세요.' };
  for (const r of rules) {
    const taken = r.key !== key && r.key.startsWith('kind:') && list.find((w) => r.words.includes(w));
    if (taken) return { error: `${categoryOf(r.category).label}에 이미 있는 낱말이에요: ${taken}` };
  }
  return { item: { words: list } };
}

// 상품 낱말 추가 창에 적은 것. 그 카테고리의 줄이 있으면 뒤에 더한다. { key, item } 또는 { error }
export function readNewWords(form, { rules }) {
  const error = categoryError(form.category);
  if (error) return { error };
  if (!split(form.words).length) return { error: '상품 낱말을 적어 주세요.' };
  const key = `kind:${form.category}`;
  const had = rules.find((r) => r.key === key)?.words || [];
  const r = readWords([...had, form.words].join(','), { rules, key });
  if (r.error) return r;
  return r.item.words.length > had.length ? { key, item: r.item } : { error: '이미 있는 낱말이에요.' };
}
