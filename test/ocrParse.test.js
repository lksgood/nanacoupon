import { describe, it, expect } from 'vitest';
import { parseCoupon, findExpiry, findAmount, findIssuer, findName } from '../src/lib/ocrParse.js';

// 실제 쿠폰 캡처를 읽은 결과를 본뜬 글(번호·주문번호는 가짜 값)
const KAKAO = `E-
cu
(cv)
모바일 상품권 5000원
0000 0000 0000 0000
교환처                                     Cu
유효기간                    2026년 12월 23일
주문번호                         0000000000
(52 카카오톡선물하기`;
const KAKAO2 = `Blitz
Hye
롯데)아몬드빼빼로(지함)
0000 0000 0000 0000
교환처                   GS25
유효기간                      2027년 2월 13일
주문번호             0000000000`;
const MEGA = `5:04                               ull = 않
MESA COFFEE
메가\\16ㅇ커피
아메리카노 500원 할인
2026.12.31 까지(27일 남음)
쿠폰번호 :
0000 0000 0000`;
const BK = `0000-0000-0000-0000
    갈릭불고기와퍼 세트

쿠폰정보

쿠폰명                                                    위클리 쿠폰
유효기간                                  2026년 09월 13일까지
제품금액                                                    9,900 원
할인금액                                               할인 2.900원`;

// 카카오톡 '내 쿠폰함' 화면. 유의사항이 길고 영문을 숫자로 잘못 읽는다
const BOX = `000000000000 코드번호 복사
9298고     메가1460ㅇ커피
[메가460ㅇ커피] (106)메가리카노
2027.01.27까지
※ 쿠폰은 교환, 환불, 연장이 불가능합니다.

[유의사항]                                             '
- 본 쿠폰은 전국 메가118(커피 매장에서 사용 가능합니다.(일부 매장 제외)
- 타 쿠폰 중복사용이나 포인트 적립 및 제휴카드 할인은 브랜드사 정책에 따릅니
다.
[사용장소]
- 울산: 홈플러스 울산점
- 경남: 김해롯데워터파크점, 김해공항국내선점
※본 쿠폰은 고객에게 전액 무상으로 제공되는 쿠폰입니다.`;

describe('유효기간', () => {
  it('한글 날짜', () => { expect(findExpiry(KAKAO)).toBe('2026-12-23'); expect(findExpiry(KAKAO2)).toBe('2027-02-13'); });
  it('점 표기와 "까지"', () => { expect(findExpiry(MEGA)).toBe('2026-12-31'); expect(findExpiry(BK)).toBe('2026-09-13'); });
  it('기간(시작~끝)이면 끝나는 날', () => { expect(findExpiry('사용기간 2026.01.01 ~ 2026.03.31')).toBe('2026-03-31'); });
  it('존재하지 않는 날짜와 날짜 없음은 빈 값', () => {
    expect(findExpiry('유효기간 2026년 2월 30일')).toBe('');
    expect(findExpiry('날짜 없는 글')).toBe('');
    expect(findExpiry('')).toBe('');
  });
  it('힌트 없는 날짜는 힌트 있는 날짜보다 뒤로 밀림', () => { expect(findExpiry('주문일 2026.12.30\n유효기간 2027.01.10')).toBe('2027-01-10'); });
});

describe('금액', () => {
  it('원 단위', () => { expect(findAmount(KAKAO)).toBe('5,000원'); expect(findAmount(BK)).toBe('9,900원'); });
  it('할인 문구에 붙은 100원 미만이나 없는 경우는 빈 값', () => { expect(findAmount('50원')).toBe(''); expect(findAmount('없음')).toBe(''); });
});

describe('가게와 이름', () => {
  it('교환처', () => { expect(findIssuer(KAKAO2)).toBe('GS25'); expect(findIssuer(KAKAO)).toBe('Cu'); expect(findIssuer(MEGA)).toBe(''); });
  it('잘못 읽은 값(숫자뿐, 이상한 기호)은 버림', () => {
    expect(findIssuer('교환처   6525')).toBe('');
    expect(findIssuer('교환처   [어리')).toBe('');
    expect(findIssuer('교환처   메가MGC커피')).toBe('메가MGC커피');
  });
  it('쿠폰명 표기가 있으면 그 값, 의미 없는 값(위클리 쿠폰)은 건너뜀', () => { expect(findName('쿠폰명   봄맞이 아메리카노')).toBe('봄맞이 아메리카노'); expect(findName(BK)).toBe('갈릭불고기와퍼 세트'); });
  it('표기가 없으면 상품 이름처럼 보이는 줄', () => { expect(findName(KAKAO2)).toBe('롯데)아몬드빼빼로(지함)'); expect(findName(MEGA)).toContain('할인'); });
  it('글자가 없거나 쓰레기뿐이면 빈 값', () => { expect(findName('')).toBe(''); expect(findName('|| \\\\ ===\n12 34')).toBe(''); });
});

describe('안내문이 긴 쿠폰', () => {
  it('안내문 대신 상품 이름과 업체를 고르고, 잘못 읽은 영문을 바로잡음', () => {
    expect(parseCoupon(BOX)).toEqual({ expiryDate: '2027-01-27', amount: '', issuer: '메가MGC커피', productName: '[메가MGC커피] (ICE)메가리카노', category: 'cafe' });
    expect(parseCoupon(BOX.replace('메가460ㅇ커피]', '메가 46ㅇ커피]')).productName).toBe('[메가MGC커피] (ICE)메가리카노');
  });
  it('안내 문장 속의 브랜드사, 교환처에서는 업체 칸이 아님', () => {
    expect(findIssuer('할인은 브랜드사 정책에 따릅니')).toBe('');
    expect(findIssuer('교환처에서 바코드를 보여 주기')).toBe('');
    expect(findIssuer('브랜드   버거킹')).toBe('버거킹');
    expect(findIssuer('사용처: 이디야')).toBe('이디야');
  });
  it('안내문만 있으면 이름을 비워 둠', () => { expect(findName('[유의사항]\n본 쿠폰은 고객에게 무상으로 제공되는 쿠폰입니다.')).toBe(''); });
  it('카페가 아니거나 다른 업체의 이름은 바꾸지 않음', () => {
    expect(parseCoupon('교환처   GS25\n롯데)아몬드빼빼로(106)').productName).toBe('롯데)아몬드빼빼로(106)');
    expect(parseCoupon('교환처   스타벅스\n아이스 카페 아메리카노').productName).toBe('아이스 카페 아메리카노');
  });
});

describe('한 번에', () => {
  it('아무 글도 없으면 모두 빈 값', () => { expect(parseCoupon(null)).toEqual({ expiryDate: '', amount: '', issuer: '', productName: '', category: '' }); });
  it('쿠폰 하나에서 네 값을 모두 추림', () => {
    expect(parseCoupon(KAKAO2)).toMatchObject({ expiryDate: '2027-02-13', issuer: 'GS25', productName: '롯데)아몬드빼빼로(지함)' });
  });
});
