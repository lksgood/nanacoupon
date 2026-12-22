// 쿠폰 카테고리와 아이콘. 그림은 직접 그린 것만 써요(상표 로고 금지). 48x48, 굵은 남색 테두리.
// key는 쿠폰에 저장되고 서버에도 올라가므로 바꾸지 않아요. 이름과 그림, 순서는 바꿔도 돼요.
export const CATEGORIES = [
  { key: 'cafe', label: '카페', art: '<path d="M20 9c-2-2 2-3 0-6M27 9c-2-2 2-3 0-6" fill="none"/><path d="M14 15h20l-3 29H17z" fill="#fff"/><path d="M15.2 23h17.6l-1.3 12H16.5z" fill="#B98253"/><rect x="11" y="10.5" width="26" height="6" rx="1.5" fill="#8A5A3B"/>' },
  { key: 'dessert', label: '빵·디저트', art: '<path d="M7 24 29 11c7 1 12 6 12 13z" fill="#FFF3D6"/><path d="M7 24h34v15H7z" fill="#FFE3A8"/><path d="M7 29.5h34v4.5H7z" fill="#FFB5D5"/><path d="M7 24h34v15H7z" fill="none"/><circle cx="29" cy="9.5" r="4" fill="#D7263D"/><path d="M29 5.5c0-2 1-3 3-3" fill="none"/>' },
  { key: 'icecream', label: '아이스크림', art: '<path d="M15 25h18l-9 20z" fill="#E8AE62"/><path d="m19.5 26 7.5 12M28.5 26 21 38" fill="none" stroke-width="1.5"/><path d="M12 25a4 4 0 0 1 1-7 11 11 0 0 1 22 0 4 4 0 0 1 1 7c-2 2-4 1-5 0-1 3-5 3-7 0-2 3-6 3-7 0-1 1-3 2-5 0z" fill="#FFB5D5"/><path d="M19 13c1-2 3-3 5-3" fill="none" stroke="#fff"/>' },
  { key: 'burger', label: '버거', art: '<path d="M7 22C7 12 15 8 24 8s17 4 17 14z" fill="#EDAA5E"/><path d="M17 15h.1M24 13h.1M31 15h.1M21 18h.1M28 18h.1" stroke-width="2.600"/><rect x="8" y="27" width="32" height="6" rx="3" fill="#7A3E22"/><path d="M5 24.5c3-3 5 2 9 0s6 2 10 0 6 2 10 0 6 3 9 0" fill="none" stroke="#2E9E62" stroke-width="4"/><path d="M8 35.5h32c0 4-2 6-6 6H14c-4 0-6-2-6-6z" fill="#EDAA5E"/>' },
  { key: 'chicken', label: '치킨', art: '<path d="m17 31-6 6" stroke-width="8"/><path d="m17 31-6 6" stroke="#fff" stroke-width="3.800"/><circle cx="8.5" cy="36.5" r="3.200" fill="#fff"/><circle cx="12" cy="40" r="3.200" fill="#fff"/><path d="m16.5 31.5-5 5" stroke="#fff" stroke-width="3.800"/><path d="M15 33c-3-6 0-15 7-21 6-5 14-5 17 0 4 5 2 13-4 18-6 6-14 7-20 3z" fill="#D9853B"/><path d="M24 17c2-2 5-3 7-2M33 24h.1M27 27h.1M22 23h.1" fill="none"/>' },
  { key: 'pizza', label: '피자', art: '<path d="M8 15 25 44l15-29z" fill="#FFD95A"/><path d="M5 13c10-8 28-8 38 0 1 2-1 5-4 4-9-5-21-5-30 0-3 1-5-2-4-4z" fill="#D9853B"/><circle cx="19" cy="22" r="3.200" fill="#D7263D"/><circle cx="29" cy="23.5" r="3.200" fill="#D7263D"/><circle cx="24.5" cy="32.5" r="2.800" fill="#D7263D"/>' },
  { key: 'meal', label: '분식·식사', art: '<path d="M9 25c2-5 6-5 8-4 2-5 9-5 11-1 4-2 9 0 11 5z" fill="#D7263D"/><path d="m18 23 5-1M27 24l5-1" stroke="#FFB9A8" stroke-width="2.400"/><path d="m27 19 9-13M31 20 41 9" fill="none"/><path d="M5 25h38c0 9-6 15-12 16H17C11 40 5 34 5 25z" fill="#fff"/><path d="M11 31c1 2 2 3 4 4" fill="none" stroke-width="1.800"/>' },
  { key: 'store', label: '편의점', art: '<path d="M9 20h30v22H9z" fill="#fff"/><path d="M27 27h8v15h-8z" fill="#80C4FF"/><path d="M13 27h9v8h-9z" fill="#FFD95A"/><path d="M8 7h32l4 11H4z" fill="#80DDB8"/><path d="M4 18c0 6 8 6 8 0 0 6 8 6 8 0 0 6 8 6 8 0 0 6 8 6 8 0 0 6 8 6 8 0z" fill="#fff"/><path d="M15 7l-3 11M24 7v11M33 7l3 11" fill="none"/>' },
  { key: 'giftcard', label: '상품권·금액권', art: '<rect x="4" y="10" width="40" height="28" rx="4" fill="#fff"/><path d="M4 18h40" fill="none"/><path d="M10 27h12M10 32h8" fill="none"/><circle cx="34" cy="29" r="5.5" fill="#FFD95A"/>' },
  { key: 'movie', label: '영화·문화', art: '<path d="M11 18h26l-4 26H15z" fill="#fff"/><path d="M18 18h4.5l.5 26h-4zM27 18h4.5l-2 26H26z" fill="#D7263D" stroke="none"/><path d="M11 18h26l-4 26H15z" fill="none"/><path d="M10 18c-3-4 1-8 4-7 0-5 7-6 9-3 3-4 9-2 9 2 5-1 8 4 5 8z" fill="#FFE9A8"/>' },
  { key: 'beauty', label: '뷰티·쇼핑', art: '<path d="M8 16h32l3 27H5z" fill="#FFB5D5"/><path d="M16 21v-7a8 8 0 0 1 16 0v7" fill="none"/><path d="M24 38c-9-6-6-12-2.5-11.5 1.5.2 2.5 2 2.5 2s1-1.800 2.5-2C30 26 33 32 24 38z" fill="#D7263D"/>' },
  { key: 'etc', label: '기타', art: '<rect x="8" y="21" width="32" height="22" rx="2" fill="#B9A2F0"/><path d="M20.5 21h7v22h-7z" fill="#FFD95A"/><rect x="5" y="14" width="38" height="8" rx="2" fill="#B9A2F0"/><path d="M20.5 14h7v8h-7z" fill="#FFD95A"/><path d="M24 14C17 14 13 11 15 7s8-1 9 7c1-8 7-11 9-7s-2 7-9 7z" fill="#FF9F66"/>' },
];
const byKey = new Map(CATEGORIES.map((c) => [c.key, c]));

// 모르는 값(빈 값, 새 버전에서 생긴 카테고리)은 null
export const categoryOf = (key) => byKey.get(key) || null;

export function categoryIcon(key) {
  const c = categoryOf(key);
  return c ? `<svg class="caticon" viewBox="0 0 48 48" aria-hidden="true">${c.art}</svg>` : '';
}

// 쿠폰 상세에 보일 카테고리 줄. 없거나 모르는 카테고리면 줄도 없다
export function categoryLine(key) {
  const c = categoryOf(key);
  return c ? `<div class="catline">${categoryIcon(key)}${c.label}</div>` : '';
}

// 저장할 값 정리: 없는 카테고리는 비우고, 카테고리 없이 아이콘만 켤 수는 없다
export function pictureFields({ category, useIcon } = {}) {
  const key = categoryOf(category) ? category : '';
  return { category: key, useIcon: !!useIcon && !!key };
}

// 목록에 아이콘을 보일지. 아이콘을 골랐거나, 사진이 없는데 카테고리가 있을 때
export function showsIcon(c) {
  return !!categoryOf(c.category) && (!!c.useIcon || !c.imageId);
}

// 쿠폰들이 가진 카테고리만, 정해진 순서로
export function usedCategories(coupons) {
  const keys = new Set(coupons.map((c) => c.category));
  return CATEGORIES.filter((c) => keys.has(c.key));
}
