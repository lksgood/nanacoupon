// 업체와 상품 이름으로 가게와 카테고리를 짐작하는 규칙. 순수 함수라 테스트로 확인한다.
// 확실하지 않으면 비워 둔다. 틀린 카테고리를 넣는 것보다 낫다.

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
// 한 글자만 달라도 흔한 다른 낱말이 되는 이름은 똑같을 때만 맞는다(또래오래와 오래오래)
const EXACT_ONLY = new Set(['또래오래', '멕시카나']);

// 그 업체에만 있는 상품 이름
const PRODUCTS = [
  ['버거킹', /와퍼/], ['맥도날드', /(?<![가-힣])빅맥|맥스파이시|맥너겟|맥모닝|맥플러리/], ['맘스터치', /싸이버거/],
  ['BBQ', /황금올리브/], ['BHC', /뿌링클/], ['교촌치킨', /허니콤보/],
  ['스타벅스', /프라푸치노/], ['배스킨라빈스', /엄마는외계인|싱글레귤러|더블주니어/],
];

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

const hangulOnly = (s) => s.replace(/[^가-힣]/g, '');
const compact = (s) => s.replace(/[^가-힣A-Za-z0-9]/g, '').toLowerCase();
const isLatin = (s) => /^[A-Za-z0-9]+$/.test(s);
const jamo = (s) => s.normalize('NFD');
const byName = new Map(SHOPS.map(([name, category]) => [name, category]));

const TABLE = SHOPS.map(([name, category, also = [], alone = []]) => {
  const loose = [name, ...also].filter((a) => !alone.includes(a) && compact(a).length >= 3 && a !== 'BBQ');
  return {
    name, category,
    loose: loose.map(compact),
    alone: alone.map((a) => (isLatin(a)
      ? new RegExp(`(?<![A-Za-z0-9])${a}(?![A-Za-z0-9])`, 'i')
      : new RegExp(`(?<![가-힣A-Za-z0-9])${a}(?![가-힣A-Za-z0-9])`))),
    aloneLen: alone.map((a) => a.length),
    fuzzy: loose.filter((a) => /^[가-힣]{3,}$/.test(a) && !EXACT_ONLY.has(a)).map((a) => ({ text: a, jamo: jamo(a) })),
  };
});

function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// 비슷하게 잘못 읽은 이름(버거깅, 스타벅수). 낱말 첫머리에서만 보고, 세 글자 이름은 낱말 끝까지 맞아야 한다('버거 키즈세트'는 버거킹이 아니다)
function fuzzyHit(words, shop) {
  const all = words.join('');
  const edges = new Set([0]);
  let at = 0;
  words.forEach((w) => { at += w.length; edges.add(at); });
  for (const f of shop.fuzzy) {
    const n = f.text.length;
    const max = n >= 5 ? 2 : 1;
    for (const s of edges) {
      if (s + n > all.length || (n === 3 && !edges.has(s + n))) continue;
      if (distance(jamo(all.slice(s, s + n)), f.jamo, max) <= max) return n;
    }
  }
  return 0;
}

// CU와 BBQ는 짧거나 상품 이름(BBQ 버거)에도 쓰여서, 가게 이름 칸이 아니면 업체로 보이는 모양일 때만 믿는다
const SHORT = [
  ['CU', /(?<![A-Za-z0-9])CU(?![A-Za-z0-9])/i, /^[^가-힣A-Za-z0-9]*CU[^가-힣A-Za-z0-9]*$|(?<![A-Za-z0-9])CU[\])\s]*(?:편의점|모바일|상품권|금액권|기프트\s*카드|\d[\d,]*\s*[만천]?\s*원\s*(?:모바일\s*)?(?:상품권|금액권|권))/],
  ['BBQ', /(?<![A-Za-z0-9])BBQ(?![A-Za-z0-9])/i, /^[^가-힣A-Za-z0-9]*BBQ[^가-힣A-Za-z0-9]*$|(?<![A-Za-z0-9])BBQ[\])\s]*(?:치킨(?!\s*(?:버거|피자))|상품권|금액권|기프트\s*카드|\d[\d,]*\s*[만천]?\s*원\s*(?:모바일\s*)?(?:상품권|금액권|권))/i],
];

// 금액(20,000원, 5천원). 이마트 24,000원이 이마트24로 보이거나 '신세계 20,000원 상품권'이 끊기지 않게 뺀다
const AMOUNT = /\d[\d,]*\s*[만천]?\s*원/g;

// 한 줄에 나오는 업체 이름들. asShop은 가게 이름 자리(교환처, 가게 이름 칸)라는 뜻
function shopsIn(line, asShop) {
  const h = hangulOnly(line); const c = compact(line.replace(AMOUNT, ' '));
  const hits = [];
  for (const shop of TABLE) {
    let hit = '';
    for (const a of shop.loose) if ((/^[가-힣]+$/.test(a) ? h : c).includes(a) && a.length > hit.length) hit = a;
    shop.alone.forEach((re, i) => { const m = line.match(re); if (m && shop.aloneLen[i] > hit.length) hit = compact(m[0]); });
    if (hit) hits.push({ name: shop.name, hit });
  }
  for (const [name, inShop, inBody] of SHORT) if ((asShop ? inShop : inBody).test(line) && !hits.some((x) => x.name === name)) hits.push({ name, hit: name.toLowerCase() });
  // 가게 자리의 GS25를 6525, G525처럼 읽는 일이 잦다
  if (asShop && /^[G6][S5]2[5S]$/i.test(c) && !hits.length) hits.push({ name: 'GS25', hit: 'gs25' });
  if (!hits.length) {
    const words = line.match(/[가-힣]+/g) || [];
    let best = null;
    for (const shop of TABLE) { const n = fuzzyHit(words, shop); if (n > (best?.n || 0)) best = { name: shop.name, n }; }
    if (best) return [best.name];
  }
  // 이마트24 안의 이마트처럼 더 긴 이름에 들어 있는 것은 뺀다
  return hits.filter((x) => !hits.some((y) => y !== x && y.hit.length > x.hit.length && y.hit.includes(x.hit))).map((x) => x.name);
}

// 안내문에는 다른 업체나 상품권 이야기가 섞여 있어서 보지 않는다
const GUIDE_HEAD = /^[^가-힣A-Za-z0-9]*(?:유의|주의|이용|사용)\s*(?:사항|안내|방법)/;
const GUIDE = /니다|세요|습니|불가|가능|않|제외|유의|고객\s*센터|문의|제휴|적립|통신사|중복|※|^\s*[·•*]|(?:구매|주문|결제|사용)\s*시/;
function bodyLines(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const end = lines.findIndex((l) => GUIDE_HEAD.test(l));
  return (end < 0 ? lines : lines.slice(0, end)).filter((l) => !GUIDE.test(l));
}

// '롯데)아몬드빼빼로'처럼 만든 회사를 앞에 적는 것은 편의점 상품 표기. 이 회사는 쓸 수 있는 가게가 아니다
const MAKER = /^[^가-힣A-Za-z(\[]*([가-힣A-Za-z]{2,8})\)\s*[가-힣A-Za-z]/;

// 할인 쿠폰이나, 상품권을 덤으로 주거나 상품권으로 낸다는 말은 상품권이 아니다
const NOT_VOUCHER = /할인|쿠폰|증정|사은|결제|가맹점|사용처/;

function isVoucher(line) {
  if (NOT_VOUCHER.test(line)) return false;
  if (/\d\s*(?:만|천)?\s*원\s*권/.test(line)) return true;
  const m = line.match(/상품권|금액권|기프트\s*카드|e\s*-?\s*카드/i);
  if (!m) return false;
  // '모바일 상품권'만 있으면 쿠폰을 두루 부르는 말일 수 있다. 금액이나 이름이 같이 있을 때만
  return /\d\s*(?:만|천)?\s*원/.test(line) || (line.length <= 24 && hangulOnly(line.replace(m[0], '').replace(/모바일|교환권/g, '')).length >= 2);
}

// 백화점, 문화, 지역상품권처럼 그 자체가 상품권인 것. 쓰는 가게(이마트, 편의점)를 알아도 상품권이다
const PURE = /(?:문화|도서|북앤라이프|온누리|지역|사랑|관광|(?:신세계|롯데|현대|갤러리아|AK플라자)(?:이마트)?)(?:상품권|금액권|기프트카드)|지역화폐/i;
const DEPARTMENT = /백화점(?:상품권|금액권|기프트카드|\d+[만천]?원권)/;
// 업체로는 쇼핑이지만 금액권은 상품권으로 보는 곳(2026-12-23 사용자 결정)
const VOUCHER_SHOPS = new Set(['이마트', '홈플러스', '롯데마트', '코스트코']);
const CULTURE = /컬[쳐처]랜드|해피머니/;
function isPureVoucher(line) {
  if (NOT_VOUCHER.test(line)) return false;
  const t = line.replace(/\d[\d,]*\s*[만천]?\s*원(?!\s*권)|모바일|전자|디지털|통합|[^가-힣A-Za-z0-9]/g, '');
  if (PURE.test(t) || (CULTURE.test(t) && isVoucher(line))) return true;
  // '스타벅스 신세계백화점 3만원권'은 백화점 안 매장의 금액권
  const m = t.match(DEPARTMENT);
  return !!m && !shopsIn(t.slice(0, m.index), false).length;
}

function kindOf(name) {
  const maker = !isVoucher(name) && name.match(MAKER); // '금강)상품권'의 금강은 만든 회사가 아니라 쓰는 가게
  if (maker) return shopsIn(maker[1], true).length ? '' : 'store';
  const found = new Set();
  for (const part of name.split(/[+&,]/)) {
    const t = hangulOnly(part);
    let best = null;
    for (const [category, words] of KINDS) {
      for (const w of words) {
        const i = t.lastIndexOf(w);
        if (i < 0) continue;
        const end = i + w.length;
        if (!best || end > best.end || (end === best.end && w.length > best.len)) best = { category, end, len: w.length };
      }
    }
    if (best) found.add(best.category);
  }
  if (found.size === 2 && found.has('cafe') && found.has('dessert')) return 'cafe'; // 커피와 케이크 세트
  return found.size === 1 ? [...found][0] : '';
}

// 여러 줄에서 찾은 업체가 하나면 그 이름까지, 여럿이면 카테고리가 같을 때만 카테고리를 쓴다
function settle(names) {
  const uniq = [...new Set(names)];
  const cats = new Set(uniq.map((n) => byName.get(n)));
  return { name: uniq.length === 1 ? uniq[0] : '', category: cats.size === 1 ? [...cats][0] : '', mart: uniq.length > 0 && uniq.every((n) => VOUCHER_SHOPS.has(n)) };
}
function fromLines(lines) {
  const own = lines.filter((l) => !MAKER.test(l) || isVoucher(l));
  const shops = own.flatMap((l) => shopsIn(l, false));
  if (shops.length) return settle(shops);
  return settle(own.flatMap((l) => { const h = hangulOnly(l); return PRODUCTS.filter(([, re]) => re.test(h)).map(([n]) => n); }));
}

// 카테고리는 위에서부터 먼저 맞는 것으로 정한다(2026-12-23 사용자 결정)
// 1. 그 자체가 상품권인 것  2. 아는 업체나 상품 종류  3. 둘 다 모르면 금액권·상품권 표시

// 사진에서 읽은 글자 전체로 짐작한다. issuer는 '교환처' 옆에서 읽은 값, rawIssuer는 그 값을 거르기 전 글자
export function guessFromText(text, { issuer = '', rawIssuer = '', productName = '' } = {}) {
  const lines = bodyLines(String(text || ''));
  const named = settle(rawIssuer ? shopsIn(rawIssuer, true) : []);
  // 가게 이름을 제대로 읽었는데 모르는 가게면, 다른 줄의 업체 이름은 상품 이름일 뿐이다
  const found = named.name || named.category || issuer ? named : fromLines(lines);
  const name = GUIDE.test(productName) ? '' : productName;
  const vouchers = lines.filter(isVoucher);
  // 업체가 엇갈리거나 모르는 가게면, 금액권 이름에 적힌 업체(스타벅스 3만원권)를 본다
  const shop = [named, fromLines(vouchers), found].find((s) => s.category);
  const known = shop?.category || kindOf(issuer) || kindOf(name);
  const pure = lines.some(isPureVoucher) || (vouchers.length && shop?.mart);
  return {
    issuer: named.name && !issuer.includes(named.name) ? named.name : issuer || found.name,
    category: pure ? 'giftcard' : known || (vouchers.length ? 'giftcard' : ''),
  };
}

// 등록 화면에 적힌 가게 이름과 상품 이름으로 짐작한다
export function guessFromForm({ issuer = '', productName = '' } = {}) {
  if (isPureVoucher(productName) || isPureVoucher(issuer)) return 'giftcard';
  // 두 칸에 나눠 적은 것(동네책방 / 상품권)도 이어서 본다
  const voucher = [productName, issuer, `${issuer} ${productName}`].some(isVoucher);
  let shop = settle(shopsIn(issuer, true));
  if (!shop.category && !kindOf(issuer) && (!issuer.trim() || isVoucher(productName))) shop = fromLines([productName]);
  if (voucher && shop.mart) return 'giftcard';
  return shop.category || kindOf(issuer) || kindOf(productName) || (voucher ? 'giftcard' : '');
}

// 등록 중인 쿠폰에 저절로 넣을 카테고리. seen은 사진에서 읽었을 때의 { category, issuer, productName }.
// 직접 고른 카테고리(없음 포함)와 이미 등록한 쿠폰에는 쓰지 않는다
export function autoCategory(draft) {
  const { seen } = draft;
  const typed = guessFromForm(draft);
  const same = (k) => (seen[k] || '').trim() === (draft[k] || '').trim();
  if (!seen || !same('issuer')) return typed;
  return same('productName') ? seen.category || typed : typed || seen.category;
}

export const SHOP_LIST = SHOPS.map(([name, category]) => ({ name, category }));
