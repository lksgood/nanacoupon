import { describe, it, expect } from 'vitest';
import { CATEGORIES } from '../src/lib/categories.js';
import { parseCoupon } from '../src/lib/ocrParse.js';
import { SHOP_LIST } from '../src/lib/shopRules.js';
import { autoCategory, guessFromForm, guessFromText } from '../src/lib/shops.js';

const read = (text) => { const { issuer, category } = parseCoupon(text); return [issuer, category]; };

describe('업체 목록', () => {
  it('이름이 겹치지 않고 있는 카테고리만 쓴다', () => {
    expect(new Set(SHOP_LIST.map((s) => s.name)).size).toBe(SHOP_LIST.length);
    const keys = CATEGORIES.map((c) => c.key);
    SHOP_LIST.forEach((s) => expect(keys).toContain(s.category));
  });
  it('모든 업체를 사진 글자, 교환처, 직접 적기에서 찾는다', () => {
    for (const s of SHOP_LIST) {
      expect(read(s.name)).toEqual([s.name, s.category]);
      expect(guessFromText('', { issuer: s.name, rawIssuer: s.name })).toEqual({ issuer: s.name, category: s.category });
      expect(guessFromForm({ issuer: s.name })).toBe(s.category);
    }
  });
});

// 실제 캡처를 읽은 결과를 본뜬 글(번호는 가짜 값)
describe('쿠폰 사진에서 읽은 글자', () => {
  it('GS25를 6525로 잘못 읽어도 교환처면 알아본다', () => {
    expect(read('525   배   6525\n롯데)아몬드빼빼로(지함)\n교환처          6525\n유효기간   2027년 2월 13일\n(52 카카오톡선물하기')).toEqual(['GS25', 'store']);
    expect(read('6525\n0000 0000')).toEqual(['', '']);
  });
  it('금액만 있는 쿠폰은 상품권', () => {
    expect(read('(00)\n모바일 상품권 5,000원\n교환처     [어리\n(52 카카오톡선물하기')).toEqual(['', 'giftcard']);
    expect(read('동네책방 3만원권\n교환처   동네책방')).toEqual(['동네책방', 'giftcard']);
  });
  it('금액권이어도 아는 업체면 그 업체 카테고리', () => {
    expect(read('스타벅스\n스타벅스 3만원권\n교환처   스타벅스')).toEqual(['스타벅스', 'cafe']);
    expect(read('올리브영 기프트카드\n30,000원')).toEqual(['올리브영', 'beauty']);
    expect(read('CU 모바일 상품권 5,000원')).toEqual(['CU', 'store']);
    expect(read('CU 5천원권')).toEqual(['CU', 'store']);
    expect(read('CU)모바일 상품권 5천원권')).toEqual(['CU', 'store']);
    expect(read('BBQ 3만원권')).toEqual(['BBQ', 'chicken']);
    expect(read('모바일 상품권 5,000원\n교환처   GS25')).toEqual(['GS25', 'store']);
    expect(read('롯데시네마 상품권 1만원권')).toEqual(['롯데시네마', 'movie']);
    expect(read('올리브영 5만원 상품권')).toEqual(['올리브영', 'beauty']);
    expect(read('스타벅스 3만원권\n교환처   전국매장')).toEqual(['전국매장', 'cafe']);
  });
  it('업체를 몰라도 상품 종류를 알면 금액보다 먼저', () => expect(read('동네 치킨 2만원권')).toEqual(['', 'chicken']));
  it('금액권에서 업체가 엇갈리면 금액권 줄의 업체를 따르고, 거기에 없으면 상품권', () => {
    expect(read('스타벅스 3만원권\n이마트')).toEqual(['', 'cafe']);
    expect(read('모바일 상품권 3만원\nGS25\n올리브영')).toEqual(['', 'giftcard']);
  });
  it.each([
    ['신세계백화점 상품권 10만원'], ['롯데백화점 10만원권'], ['현대백화점 모바일 상품권'], ['신세계상품권 5만원\n교환처   이마트'],
    ['신세계이마트 상품권'], ['롯데 모바일상품권 5만원\n교환처   롯데마트'], ['신세계)모바일 상품권 5만원'], ['갤러리아 상품권'],
    ['문화상품권 1만원\n교환처   CU'], ['컬쳐랜드 5,000원권\nCU 편의점'], ['도서문화상품권\n교보문고'],
    ['온누리상품권 1만원'], ['서울사랑상품권'], ['지역상품권 5만원'], ['지역사랑상품권\nGS25'], ['경기 지역화폐'], ['국민관광상품권\n롯데마트'],
  ])('백화점·문화·지역상품권은 쓰는 가게를 알아도 상품권: %s', (text) => expect(read(text)[1]).toBe('giftcard'));
  it.each([
    ['신세계이마트\n신세계 이마트 20,000원 상품권\n~2027년 02월 21일까지 사용\n교환처:신세계백화점, 이마트 상품권 교환05\\'],
    ['롯데 5만원 상품권\n교환처   롯데마트'], ['현대백화점 100,000원 모바일 상품권'], ['문화 1만원 상품권\n교환처   CU'],
    ['신세계 이마트 2만원권'], ['이마트 상품권 5만원'], ['이마트 24,000원권'], ['홈플러스 5만원 상품권'], ['롯데마트 상품권 5만원'], ['코스트코 10만원권'], ['모바일 상품권 3만원\n교환처   홈플러스'], ['모바일 상품권 3만원\n홈플러스\n롯데마트'], ['모바일 상품권 3만원\n교환처   이마트'],
  ])('이름과 상품권 사이에 금액이 있어도, 마트여도 상품권: %s', (text) => expect(read(text)[1]).toBe('giftcard'));
  it.each([
    ['CU 5,000원 상품권', 'store'], ['BBQ 2만원 상품권', 'chicken'], ['스타벅스 3만원 상품권', 'cafe'], ['이마트24 5천원권', 'store'], ['이마트24 모바일 상품권 5,000원', 'store'],
    ['롯데시네마 1만원 상품권', 'movie'], ['홈플러스\n물티슈 9,900원', 'beauty'], ['코스트코', 'beauty'], ['이마트\n물티슈 9,900원', 'beauty'], ['스타벅스 신세계백화점 3만원 상품권', 'cafe'],
  ])('업체를 따라가는 것은 그대로: %s', (text, want) => expect(read(text)[1]).toBe(want));
  it.each([
    ['교환처   롯데백화점\n아메리카노', 'cafe'], ['스타벅스 신세계백화점점 3만원권', 'cafe'], ['스타벅스 신세계백화점 3만원권', 'cafe'],
    ['버거킹 와퍼\n백화점 상품권 증정', 'burger'], ['버거킹\n유의사항\n문화상품권 결제', 'burger'], ['GS25\n지역화폐 결제', 'store'],
  ])('상품권이나 백화점 이야기가 섞여 있을 뿐이면 따르지 않는다: %s', (text, want) => expect(read(text)[1]).toBe(want));
  it('할인 쿠폰은 금액이 있어도 업체를 따른다', () => {
    expect(read('메가\\16ㅇ커피\n아메리카노 500원 할인')).toEqual(['메가MGC커피', 'cafe']);
    expect(read('[선착순 22만명] 엽떡 9900원쿠폰\n대상 매장\n사용 안내')).toEqual(['동대문엽기떡볶이', 'meal']);
    expect(read('BBQ\n5,000원 할인권')).toEqual(['BBQ', 'chicken']);
  });
  it('업체 이름이 없어도 그 업체 상품이면 찾는다', () => expect(read('갈릭불고기와퍼 세트\n주문방법   매장 / 킹오더\n제품금액   9,900 원')).toEqual(['버거킹', 'burger']));
  it('아메리카노만 있으면 카페만 고른다', () => expect(read('아메리카노 T 2잔')).toEqual(['', 'cafe']));
  it('띄어쓰기와 한두 글자 틀린 이름', () => {
    expect(read('버 거 킹')).toEqual(['버거킹', 'burger']);
    expect(read('버거깅')).toEqual(['버거킹', 'burger']);
    expect(read('교환처   스타벅수')).toEqual(['스타벅스', 'cafe']);
    expect(read('배스긴라빈스')).toEqual(['배스킨라빈스', 'icecream']);
  });
  it('가게 이름에 지점이 붙어 있으면 그대로 둔다', () => expect(read('교환처   스타벅스 강남점')).toEqual(['스타벅스 강남점', 'cafe']));
});

describe('잘못 잡지 않기', () => {
  it.each([
    ['카카오톡 선물하기'], ['모바일 상품권'], ['오래오래 행복하세요'], ['아저씨유머'],
    ['본죽은깨'], ['cu\n(cv)'], ['유의사항\n버거킹 매장에서 쓸 수 없어요\n스타벅스 3만원권'], ['스타벅스에서는 사용할 수 없습니다'], [''],
  ])('%s', (text) => expect(guessFromText(text).issuer).toBe(''));
  it('안내문만 있으면 카테고리도 비운다', () => expect(guessFromText('유의사항\n스타벅스 3만원권')).toEqual({ issuer: '', category: '' }));
  it('버거 키즈세트는 버거킹이 아니고, 바비큐와 BBQ 버거는 BBQ가 아니다', () => {
    expect(read('버거 키즈세트')[0]).toBe('');
    expect(read('바비큐 피자')).toEqual(['', 'pizza']);
    expect(read('통모짜 BBQ 버거')).toEqual(['', 'burger']);
  });
  it('이마트24와 이마트, 노브랜드버거를 구별한다', () => {
    expect(read('이마트24')).toEqual(['이마트24', 'store']);
    expect(read('이마트')).toEqual(['이마트', 'beauty']);
  });
  it('편의점 상품을 만든 회사는 가게가 아니다', () => {
    expect(read('교환처   GS25\n스타벅스)카페라떼 200ml')).toEqual(['GS25', 'store']);
    expect(read('스타벅스)카페라떼 200ml')).toEqual(['', '']);
    expect(read('동서)맥심 커피')).toEqual(['', 'store']);
  });
  it('모르는 가게를 제대로 읽었으면 상품 속 업체 이름에 끌려가지 않는다', () => expect(read('교환처   동네마트\n스타벅스 캔')).toEqual(['동네마트', '']));
  it('업체가 여럿이면 카테고리가 같을 때만 쓴다', () => {
    expect(read('GS25\n세븐일레븐')).toEqual(['', 'store']);
    expect(read('버거킹\n스타벅스')).toEqual(['', '']);
  });
});

describe('직접 적은 이름', () => {
  it.each([
    ['버거킹', '', 'burger'], ['cu', '', 'store'], ['동네 치킨집', '', 'chicken'], ['', '치킨버거 세트', 'burger'], ['', '불고기피자', 'pizza'],
    ['', '아이스크림케이크', 'icecream'], ['', '치즈케이크', 'dessert'], ['', '아메리카노+치즈케이크', 'cafe'], ['', '치킨+피자', ''],
    ['스타벅스', '3만원권', 'cafe'], ['', '스타벅스 3만원권', 'cafe'], ['CU', '모바일 상품권 5,000원', 'store'], ['', 'CU 상품권', 'store'],
    ['동네책방', '3만원권', 'giftcard'], ['동네책방', '상품권', 'giftcard'], ['롯데백화점', '상품권', 'giftcard'], ['롯데백화점', '10만원권', 'giftcard'],
    ['이마트', '신세계상품권 5만원', 'giftcard'], ['CU', '문화상품권', 'giftcard'], ['롯데백화점', '아메리카노', 'cafe'], ['', '모바일 상품권', ''], ['', '1만원 할인쿠폰', ''],
    ['이마트', '2만원권', 'giftcard'], ['이마트', '', 'beauty'], ['홈플러스', '상품권', 'giftcard'], ['롯데마트', '3만원권', 'giftcard'], ['코스트코', '', 'beauty'], ['이마트24', '5천원권', 'store'], ['', '신세계 이마트 20,000원 상품권', 'giftcard'],
    ['온누리상품권', '', 'giftcard'], ['해피머니', '', 'giftcard'], ['', '치킨 2만원권', 'chicken'], ['버거킹', '아메리카노', 'burger'], ['', '이름 없음', ''], ['', '', ''], ['버거', '', 'burger'],
  ])('%s / %s → %s', (issuer, productName, want) => expect(guessFromForm({ issuer, productName })).toBe(want));
});

describe('등록 중인 쿠폰', () => {
  const seen = { category: 'giftcard', issuer: '스타벅스', productName: '스타벅스' };
  it('사진에서 읽은 그대로면 사진 전체로 짐작한 값', () => expect(autoCategory({ issuer: '스타벅스 ', productName: '스타벅스', seen })).toBe('giftcard'));
  it('가게 이름을 고치면 새 이름을 따른다', () => {
    expect(autoCategory({ issuer: '버거킹', productName: '스타벅스', seen })).toBe('burger');
    expect(autoCategory({ issuer: '우리동네', productName: '', seen })).toBe('');
  });
  it('상품 이름만 고쳤을 때 새 이름으로 모르면 사진에서 본 값', () => expect(autoCategory({ issuer: '', productName: '선물', seen: { category: 'store', issuer: '', productName: '빼빼로' } })).toBe('store'));
  it('사진을 읽지 않았으면 적은 이름만', () => expect(autoCategory({ issuer: 'BHC', productName: '' })).toBe('chicken'));
});
