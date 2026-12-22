// iPhone에서 키보드 등이 닫힌 뒤 화면 기준이 어긋난 채 남아 position:fixed 요소(하단 탭 등)가 위로 뜨는 문제를 되돌린다.
// WebKit 297779·300523. 두 가지로 나타난다.
//  offset: 보이는 화면(visualViewport)이 아래로 밀린 채 남는다
//  short : 홈 화면 앱의 창 높이가 키보드가 있던 때처럼 줄어든 채 남는다
const SETTLE = 250; // 스크롤이나 키보드 움직임이 멎고 나서 확인한다

export function findDrift({ innerHeight, top, height, scale, tallest, standalone, typing }) {
  if (typing || Math.abs(scale - 1) > 0.01) return { kind: null, shift: 0 }; // 키보드가 떠 있거나 확대한 상태는 정상
  const shift = Math.round(top + height - innerHeight);
  if (top > 1) return { kind: 'offset', shift: shift > 1 ? shift : 0 };
  if (standalone && tallest - innerHeight > 4) return { kind: 'short', shift: 0 };
  return { kind: null, shift: 0 };
}

const NOT_TYPED = new Set(['button', 'checkbox', 'radio', 'range', 'file', 'submit', 'reset', 'image', 'color', 'hidden']);
export function isTyping(el) {
  if (!el) return false;
  if (el.tagName === 'INPUT') return !NOT_TYPED.has(el.type);
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.isContentEditable;
}

export function keepViewport({ win = window, app, standalone }) {
  const doc = win.document;
  const vv = win.visualViewport;
  if (!vv) return () => {};
  const root = doc.documentElement;
  const tallest = new Map(); // 창 너비(가로·세로 방향)마다 가장 컸던 높이
  let timer = 0;
  let touching = false;
  let nudged = false; // 한 번 어긋날 때 한 번만 되돌려 본다
  let shift = 0;

  function read() {
    const w = win.innerWidth;
    tallest.set(w, Math.max(tallest.get(w) || 0, win.innerHeight));
    return findDrift({ innerHeight: win.innerHeight, top: vv.offsetTop, height: vv.height, scale: vv.scale, tallest: tallest.get(w), standalone, typing: isTyping(doc.activeElement) });
  }
  function setShift(px) {
    if (px === shift) return;
    shift = px;
    root.classList.toggle('vv-shifted', px > 0);
    if (px > 0) root.style.setProperty('--vv-shift', `${px}px`);
    else root.style.removeProperty('--vv-shift');
  }
  // 1px 스크롤했다가 돌아오면 iOS가 화면 기준을 다시 잡는다. 스크롤할 게 없는 짧은 화면은 잠깐 늘려서 한다
  function nudge() {
    const y = win.scrollY;
    root.style.minHeight = `${win.innerHeight + 2}px`;
    const step = y + win.innerHeight + 1 < root.scrollHeight ? 1 : -1;
    win.scrollTo(0, y + step);
    const moved = win.scrollY;
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
      if (!touching && win.scrollY === moved) win.scrollTo(0, y); // 그 사이 다른 스크롤이 있었으면 건드리지 않는다
      root.style.minHeight = '';
      schedule();
    }));
  }
  // 화면 전체를 한 번 접었다 펴서 창 높이를 다시 재게 한다. 그려지기 전에 끝나서 깜빡이지 않는다
  function relayout() {
    const y = win.scrollY;
    const rows = [...app.querySelectorAll('.scrollrow')].map((el) => [el, el.scrollLeft]);
    const before = app.style.display;
    app.style.display = 'none';
    void root.offsetHeight;
    app.style.display = before;
    rows.forEach(([el, x]) => { el.scrollLeft = x; });
    win.scrollTo(0, y);
  }
  function check() {
    timer = 0;
    if (touching || doc.visibilityState === 'hidden') return; // 손을 떼거나 앱으로 돌아오면 다시 확인한다
    const d = read();
    if (!d.kind) { nudged = false; setShift(0); return; }
    if (!nudged) {
      nudged = true;
      if (d.kind === 'short') relayout();
      nudge();
      return;
    }
    if (d.kind === 'short') { tallest.set(win.innerWidth, win.innerHeight); nudged = false; return; } // 그대로면 이 높이가 정상이라고 본다
    setShift(d.shift); // 되돌아오지 않으면 어긋난 만큼 내려서 화면 끝에 맞춘다
  }
  function schedule() {
    win.clearTimeout(timer);
    timer = win.setTimeout(check, SETTLE);
  }
  function onMove() {
    if (shift) setShift(read().shift); // 내려 둔 동안에는 기준이 돌아오는 즉시 따라간다
    schedule();
  }
  const onTouch = (e) => { touching = e.touches.length > 0; schedule(); };

  const on = [
    [vv, 'resize', onMove], [vv, 'scroll', onMove], [win, 'resize', onMove], [win, 'scroll', onMove], [win, 'pageshow', schedule],
    [doc, 'focusin', onMove], [doc, 'focusout', schedule], [doc, 'visibilitychange', schedule],
    [doc, 'touchstart', onTouch], [doc, 'touchend', onTouch], [doc, 'touchcancel', onTouch],
  ];
  on.forEach(([t, name, fn]) => t.addEventListener(name, fn, { passive: true }));
  read();
  schedule();
  return () => { win.clearTimeout(timer); on.forEach(([t, name, fn]) => t.removeEventListener(name, fn)); };
}
