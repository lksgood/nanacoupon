// 페이지 자체는 절대 스크롤하지 않고, 안쪽 칸(.screen)만 스크롤한다.
// iPhone 홈 화면 앱은 페이지가 스크롤되면 화면에 고정한 것(하단 메뉴, 창, 잠금 화면)을 위로 밀어 그려서 아래에 틈이 생긴다.
// 이 어긋남은 앱에서 잴 수 없어서, 생긴 뒤에 되돌리는 대신 페이지가 스크롤될 일이 없게 한다. 같은 이유로 position:fixed도 쓰지 않는다.

const NOT_TYPED = new Set(['button', 'checkbox', 'radio', 'range', 'file', 'submit', 'reset', 'image', 'color', 'hidden']);
export function isTyping(el) {
  if (!el) return false;
  if (el.tagName === 'INPUT') return !NOT_TYPED.has(el.type);
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.isContentEditable;
}

// 화면 키보드가 올라오는 칸인지. 날짜와 고르기 칸은 키보드 대신 작은 창이 뜬다
const PICKERS = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
export const usesKeyboard = (el) => isTyping(el) && el.tagName !== 'SELECT' && !PICKERS.has(el.type);

// 키보드가 가린 높이. 입력 중이 아니거나 차이가 작으면(주소창 등) 0
export function keyboardHeight({ innerHeight, height, scale, typing }) {
  if (!typing || Math.abs(scale - 1) > 0.01) return 0;
  const h = Math.round(innerHeight - height);
  return h > 100 ? h : 0;
}

// onStatusTap을 주면 화면 맨 위 시계(상태표시줄)를 눌렀을 때 부른다. iOS는 이 누르기를 앱에 알려 주지 않고 페이지만 맨 위로 올린다.
// 그래서 페이지를 1px만 길게 만들어 1px 내려 두고(app.css의 .tap-top), 손대지 않았는데 0으로 올라가면 누른 것으로 본다.
const QUIET = 400; // 키보드나 화면 크기가 바뀐 뒤 이만큼은 누르기로 보지 않는다
const QUIET_TOUCH = 100; // 손을 뗐거나 자리를 되돌린 직후
const PUT_BACK = 300; // 맨 위로 가는 iOS 움직임이 끝난 뒤 1px 자리로 돌린다

// 손으로 쓰는 기기에서 글자를 적는 동안에는 html에 typing을 붙이고, 적는 칸이 바뀔 때마다 onType으로 알려 준다.
// 키보드가 떴는지를 높이로 재지 않는 이유: iPhone 홈 화면 앱에서 키보드가 떠도 가린 높이가 0으로 나온 적이 있다(v0.23.0).
// --pan은 iOS가 화면을 밀어 올린 거리다. 위쪽 줄이 그만큼 따라 내려온다(app.css)
export function lockPage({ win = window, onStatusTap = null, onType = null, touch = win.navigator.maxTouchPoints > 0 } = {}) {
  const doc = win.document;
  const root = doc.documentElement;
  const vv = win.visualViewport;
  let kb = 0;
  let pan = 0;
  let field = null;
  const rest = onStatusTap ? 1 : 0; // 페이지가 늘 머무는 자리
  let atRest = false;
  let touching = false;
  let busyUntil = 0;
  let timer = 0;
  root.classList.toggle('tap-top', !!onStatusTap);
  const busy = (ms) => { busyUntil = Math.max(busyUntil, win.performance.now() + ms); };
  const onChange = () => busy(QUIET);
  const settle = () => { if (!touching && !isTyping(doc.activeElement) && (win.scrollX || win.scrollY !== rest)) { win.scrollTo(0, rest); busy(QUIET_TOUCH); } atRest = win.scrollY === rest; };
  function update() {
    const typing = isTyping(doc.activeElement);
    const next = vv ? keyboardHeight({ innerHeight: win.innerHeight, height: vv.height, scale: vv.scale, typing }) : 0;
    if (next !== kb) { // 키보드에 가린 아래쪽 칸까지 스크롤할 수 있게 그만큼 여백을 준다
      kb = next;
      if (kb) root.style.setProperty('--kb', `${kb}px`); else root.style.removeProperty('--kb');
    }
    const moved = typing ? Math.min(kb || root.clientHeight, Math.max(0, Math.round(win.scrollY + (vv?.offsetTop || 0)) - rest)) : 0;
    if (moved !== pan) {
      pan = moved;
      if (pan) root.style.setProperty('--pan', `${pan}px`); else root.style.removeProperty('--pan');
    }
    const now = touch && usesKeyboard(doc.activeElement) ? doc.activeElement : null;
    if (now !== field) {
      field = now;
      root.classList.toggle('typing', !!field);
      if (field) onType?.(field);
    }
    // 입력칸을 보여 주려고 iOS가 페이지를 올리는 것만 허용하고, 입력이 끝나면 바로 처음 자리로 둔다
    if (typing) { atRest = false; return; }
    if (rest && win.scrollY <= 0) { // 0으로 올라간 것은 누르기일 수 있어서 잠시 뒤에 돌린다
      if (atRest && !touching && win.performance.now() > busyUntil) onStatusTap();
      atRest = false;
      win.clearTimeout(timer);
      timer = win.setTimeout(settle, PUT_BACK);
    } else settle();
  }
  const on = [
    [win, 'scroll'], [win, 'resize'], [win, 'pageshow'], [doc, 'visibilitychange'], [doc, 'focusin'],
    ...(vv ? [[vv, 'resize'], [vv, 'scroll']] : []),
  ];
  // 누르는 동안 화면을 다시 그려 누른 칸이 사라지면 touchend가 문서까지 올라오지 않는다. 그래서 누른 칸에서 직접 받는다
  const onTouchEnd = (e) => {
    if (e.touches.length) return;
    touching = false;
    busy(QUIET_TOUCH);
    if (win.scrollY === rest) return; // 페이지가 제자리면 손을 뗀 직후의 시계 누르기도 받는다
    atRest = false;
    win.clearTimeout(timer);
    timer = win.setTimeout(settle, PUT_BACK);
  };
  const onTouchStart = (e) => {
    touching = true;
    ['touchend', 'touchcancel'].forEach((name) => e.target.addEventListener(name, onTouchEnd, { once: true, passive: true }));
  };
  const later = () => win.setTimeout(update, 0); // focusout 때는 아직 입력칸이 활성이고, 다음 칸으로 넘어가는 중일 수도 있다
  const marks = rest ? [[win, 'resize'], [win, 'pageshow'], [doc, 'visibilitychange'], [doc, 'focusin'], [doc, 'focusout'], ...(vv ? [[vv, 'resize']] : [])] : [];
  marks.forEach(([t, name]) => t.addEventListener(name, onChange, { passive: true })); // update보다 먼저 등록해서 먼저 적힌다
  if (rest) doc.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  on.forEach(([t, name]) => t.addEventListener(name, update, { passive: true }));
  doc.addEventListener('focusout', later);
  update();
  settle();
  return () => {
    win.clearTimeout(timer);
    marks.forEach(([t, name]) => t.removeEventListener(name, onChange));
    doc.removeEventListener('touchstart', onTouchStart, { capture: true });
    on.forEach(([t, name]) => t.removeEventListener(name, update)); doc.removeEventListener('focusout', later);
  };
}

// 적는 칸을 스크롤 칸의 위쪽으로 올린다. iOS는 적는 칸이 키보드에 가릴 때만 화면을 통째로 밀기 때문에, 미리 올려 두면 밀지 않는다.
// 키보드 높이는 기기마다 다르고 못 잴 때도 있어서 쓰지 않는다. 이미 위쪽(5분의 2 안)에 다 보이면 그대로 둔다
export function liftField(screen, field, gap = 12) {
  const view = screen.getBoundingClientRect();
  const box = field.getBoundingClientRect();
  if (box.top >= view.top && box.bottom <= view.top + (view.bottom - view.top) * 0.4) return;
  screen.scrollTop += box.top - gap - view.top;
}

// 칸을 맨 위로 올린다. iPhone은 손을 뗀 뒤 저절로 미끄러지거나 끝에서 튕기는 동안에는 이 명령을 무시해서,
// 먼저 미끄러짐을 멈추고, 그래도 안 움직이면 바로 옮긴다
export function scrollToTop(el, { smooth = true, win = window } = {}) {
  if (el.scrollTop <= 0) return;
  el.style.overflowY = 'hidden';
  let left = 12;
  let last = el.scrollTop;
  let timer = 0;
  const stop = () => { win.clearTimeout(timer); el.removeEventListener('touchstart', stop); };
  const watch = () => {
    if (el.scrollTop <= 0 || !left) { stop(); return; }
    left -= 1;
    if (el.scrollTop >= last - 1) el.scrollTo({ top: 0, behavior: 'instant' });
    last = el.scrollTop;
    timer = win.setTimeout(watch, 150);
  };
  win.requestAnimationFrame(() => {
    el.style.overflowY = '';
    el.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
    timer = win.setTimeout(watch, 150);
  });
  el.addEventListener('touchstart', stop, { passive: true }); // 다시 손을 대면 그만둔다
}

// 화면의 최대 높이와 위아래 안전 영역. 잠깐 보이지 않는 칸을 넣어서 잰다
export function measureEdges(win = window) {
  const doc = win.document;
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:100lvh;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:content-box';
  doc.body.appendChild(probe);
  const cs = win.getComputedStyle(probe);
  const edges = { lvh: px(cs.height), top: px(cs.paddingTop), bottom: px(cs.paddingBottom) };
  probe.remove();
  return edges;
}
const px = (v) => Math.round(parseFloat(v) || 0);
// 앱 관리자에게 보이는 화면 크기 값(screenHud.js). 틈이 또 생기면 캡처 한 장으로 원인을 좁힐 수 있다
export function screenReport(win = window, { lvh, top, bottom } = measureEdges(win)) {
  const doc = win.document;
  const vv = win.visualViewport;
  const n = px;
  const bar = doc.querySelector('.tabbar-wrap')?.getBoundingClientRect().bottom;
  return [
    `화면 ${win.screen.width}×${win.screen.height}`, `창 ${n(win.innerHeight)}`, `보임 ${vv ? `${n(vv.height)}+${n(vv.offsetTop)}` : '-'}`,
    `최대 ${lvh}`, `본문 ${n(doc.body.getBoundingClientRect().height)}`, `밀림 ${n(win.scrollY)}`, `위 ${top}`, `아래 ${bottom}`, `메뉴 끝 ${bar == null ? '-' : n(bar)}`,
  ].join(' · ');
}
