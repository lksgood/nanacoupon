// 페이지 자체는 절대 스크롤하지 않고, 안쪽 칸(.screen)만 스크롤한다.
// iPhone 홈 화면 앱은 페이지가 스크롤되면 화면에 고정한 것(하단 메뉴, 창, 잠금 화면)을 위로 밀어 그려서 아래에 틈이 생긴다.
// 이 어긋남은 앱에서 잴 수 없어서, 생긴 뒤에 되돌리는 대신 페이지가 스크롤될 일이 없게 한다. 같은 이유로 position:fixed도 쓰지 않는다.

const NOT_TYPED = new Set(['button', 'checkbox', 'radio', 'range', 'file', 'submit', 'reset', 'image', 'color', 'hidden']);
export function isTyping(el) {
  if (!el) return false;
  if (el.tagName === 'INPUT') return !NOT_TYPED.has(el.type);
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.isContentEditable;
}

// 키보드가 가린 높이. 입력 중이 아니거나 차이가 작으면(주소창 등) 0
export function keyboardHeight({ innerHeight, height, scale, typing }) {
  if (!typing || Math.abs(scale - 1) > 0.01) return 0;
  const h = Math.round(innerHeight - height);
  return h > 100 ? h : 0;
}

export function lockPage(win = window) {
  const doc = win.document;
  const root = doc.documentElement;
  const vv = win.visualViewport;
  let kb = 0;
  function update() {
    const typing = isTyping(doc.activeElement);
    const next = vv ? keyboardHeight({ innerHeight: win.innerHeight, height: vv.height, scale: vv.scale, typing }) : 0;
    if (next !== kb) { // 키보드에 가린 아래쪽 칸까지 스크롤할 수 있게 그만큼 여백을 준다
      kb = next;
      if (kb) root.style.setProperty('--kb', `${kb}px`); else root.style.removeProperty('--kb');
    }
    // 입력칸을 보여 주려고 iOS가 페이지를 올리는 것만 허용하고, 입력이 끝나면 바로 처음 자리로 둔다
    if (!typing && (win.scrollX || win.scrollY)) win.scrollTo(0, 0);
  }
  const on = [
    [win, 'scroll'], [win, 'resize'], [win, 'pageshow'], [doc, 'visibilitychange'], [doc, 'focusin'],
    ...(vv ? [[vv, 'resize'], [vv, 'scroll']] : []),
  ];
  const later = () => win.setTimeout(update, 0); // focusout 때는 아직 입력칸이 활성이고, 다음 칸으로 넘어가는 중일 수도 있다
  on.forEach(([t, name]) => t.addEventListener(name, update, { passive: true }));
  doc.addEventListener('focusout', later);
  update();
  return () => { on.forEach(([t, name]) => t.removeEventListener(name, update)); doc.removeEventListener('focusout', later); };
}

// 설정 > 정보에 보이는 화면 크기 값. 틈이 또 생기면 캡처 한 장으로 원인을 좁힐 수 있다
export function screenReport(win = window) {
  const doc = win.document;
  const vv = win.visualViewport;
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:0;height:100lvh;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:content-box';
  doc.body.appendChild(probe);
  const cs = win.getComputedStyle(probe);
  const n = (v) => Math.round(parseFloat(v) || 0);
  const [lvh, top, bottom] = [n(cs.height), n(cs.paddingTop), n(cs.paddingBottom)];
  probe.remove();
  const bar = doc.querySelector('.tabbar-wrap')?.getBoundingClientRect().bottom;
  return [
    `화면 ${win.screen.width}×${win.screen.height}`, `창 ${n(win.innerHeight)}`, `보임 ${vv ? `${n(vv.height)}+${n(vv.offsetTop)}` : '-'}`,
    `최대 ${lvh}`, `본문 ${n(doc.body.getBoundingClientRect().height)}`, `밀림 ${n(win.scrollY)}`, `위 ${top}`, `아래 ${bottom}`, `메뉴 끝 ${bar == null ? '-' : n(bar)}`,
  ].join(' · ');
}
