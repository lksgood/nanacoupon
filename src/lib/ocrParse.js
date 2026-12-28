// OCR로 읽은 글자에서 쿠폰 정보를 추리는 규칙. 순수 함수라 테스트로 확인한다.
// 결과는 "추정"이라서 화면에서 사용자가 확인·수정한 뒤 저장한다.
import { isValidDateStr } from './dates.js';
import { bodyLines, fixShopName, guessFromText } from './shops.js';

const pad = (n) => String(n).padStart(2, '0');
const DATE_RE = /(20\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})/g;
const DATE_HINT = /유효|기간|까지|만료|사용/;

function datesIn(line) {
  const out = [];
  for (const m of line.matchAll(DATE_RE)) {
    const s = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    if (isValidDateStr(s)) out.push(s);
  }
  return out;
}

export function findExpiry(text) {
  const lines = text.split('\n');
  const hinted = []; const any = [];
  for (const line of lines) {
    const ds = datesIn(line);
    if (!ds.length) continue;
    (DATE_HINT.test(line) ? hinted : any).push(...ds);
  }
  const pool = hinted.length ? hinted : any;
  if (!pool.length) return '';
  return pool.sort().at(-1); // 기간(시작~끝)이면 끝나는 날
}

export function findAmount(text) {
  const m = text.match(/(\d{1,3}(?:,\d{3})+|\d{3,6})\s*원(?![ \t]*(?:할인|이상))/);
  if (!m) return '';
  const n = Number(m[1].replace(/,/g, ''));
  return n >= 100 ? `${n.toLocaleString('ko-KR')}원` : '';
}

// '교환처' 옆에 적힌 글자 그대로. 잘못 읽은 글자도 들어 있다. '브랜드사 정책', '교환처에서' 같은 안내 문장은 아니다
function rawIssuer(text) {
  const m = text.match(/(?:교환처|사용처|대상\s*매장|(?<!노)브랜드)(?![사별에의은는을를])\s*[:：]?\s*([^\n]{2,24})/);
  return m ? m[1].replace(/[|\\]/g, '').trim().split(/\s{2,}/)[0].trim() : '';
}
export function findIssuer(text) {
  const v = rawIssuer(text);
  // 글자를 잘못 읽으면 숫자나 기호만 남는 일이 많아서, 글자(한글·영문)가 있고 이상한 기호가 없을 때만 쓴다
  const ok = /^[가-힣A-Za-z0-9&+()·.'\- ]{2,24}$/.test(v) && /[가-힣A-Za-z]/.test(v) && !/^(사용|안내|전체|없음|유효\s*기간|주문\s*번호)/.test(v);
  return ok ? v : '';
}

const STOP = /유효|기간|교환처|주문번호|카카오|쿠폰번호|사용|안내|모바일\s*상품권|바코드|쿠폰정보|주문방법|결제|금액|유의|문의|선물|받은|보낸|확인|배송|설정|매장|만료|코드\s*번호|쿠폰함/;
export function findName(text) {
  const named = text.match(/(?:쿠폰명|상품명|제품명)\s*[:：]?\s*([^\n]{2,40})/);
  if (named) { const v = named[1].trim().split(/\s{3,}/)[0].trim(); if (v && !/^위클리/.test(v)) return v; }
  // 유의사항의 긴 문장이 상품 이름보다 점수가 높아서, 안내문은 빼고 고른다
  const lines = bodyLines(text).map((l) => l.replace(/[|\\_=]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  let best = ''; let bestScore = 0;
  for (const l of lines) {
    const hangul = (l.match(/[가-힣]/g) || []).length;
    if (hangul < 3 || l.length > 32 || STOP.test(l)) continue;
    const digits = (l.match(/\d/g) || []).length;
    if (digits > l.length / 2 || /^\d{1,2}:\d{2}/.test(l)) continue;
    const garbage = (l.match(/[^가-힣A-Za-z0-9()\[\].,~·%\s&+\-']/g) || []).length;
    const score = hangul - garbage * 2 + (/(할인|세트|상품권|쿠폰|권|교환|무료|증정)/.test(l) ? 3 : 0);
    if (score > bestScore) { best = l; bestScore = score; }
  }
  return bestScore >= 3 ? best : '';
}

// 커피 이름의 (ICE)를 (106), (1CE)처럼 읽는다
const fixIce = (name) => name.replace(/([(\[])[1Il|][0CcGO6][6EeB8]([)\]])/g, '$1ICE$2');

export function parseCoupon(text) {
  const t = String(text || '');
  const seen = findName(t);
  const shop = guessFromText(t, { issuer: findIssuer(t), rawIssuer: rawIssuer(t), productName: seen });
  const named = fixShopName(seen, shop.issuer);
  const productName = shop.category === 'cafe' ? fixIce(named) : named;
  return { expiryDate: findExpiry(t), amount: findAmount(t), issuer: shop.issuer, productName, category: shop.category };
}
