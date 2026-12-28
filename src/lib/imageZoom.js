// 원본 이미지 보기의 확대. 페이지 확대(브라우저 확대)를 쓰면 닫기 버튼과 앱 화면까지 커지니, 그림의 크기와 자리만 바꾼다.
// 두 손가락으로 벌리기, 확대한 채 밀기, 두 번 톡(2.5배 ↔ 원래 크기). 모두 폰 안에서만 처리한다.

export const MAX_ZOOM = 6;
const TAP_ZOOM = 2.5;
const TAP_MOVE = 10; // 이보다 많이 움직이면 톡이 아니다
const TAP_MS = 300; // 이보다 오래 누르면 톡이 아니다
const DOUBLE_MS = 350;
const DOUBLE_DIST = 40;

// 그림을 화면 칸에 꼭 맞춘 크기
export function fitSize(natural, stage) {
  const k = Math.min(stage.width / natural.width, stage.height / natural.height);
  return { width: natural.width * k, height: natural.height * k };
}

// view = { scale, x, y }. x, y는 그림 가운데가 칸 가운데에서 벗어난 거리. 그림 밖 빈 곳이 보일 만큼은 밀리지 않는다
export function clampView({ scale, x, y }, base, stage) {
  const s = Math.min(MAX_ZOOM, Math.max(1, scale));
  const mx = Math.max(0, (base.width * s - stage.width) / 2);
  const my = Math.max(0, (base.height * s - stage.height) / 2);
  return { scale: s, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
}

// from 자리(칸 가운데 기준)에 있던 그림 지점이 to 자리에 오도록 factor배 한다
export function zoomAt(view, factor, from, to, base, stage) {
  const scale = Math.min(MAX_ZOOM, Math.max(1, view.scale * factor));
  const r = scale / view.scale;
  return clampView({ scale, x: to.x - (from.x - view.x) * r, y: to.y - (from.y - view.y) * r }, base, stage);
}

export function zoomable(stageEl, img, { win = window } = {}) {
  let view = { scale: 1, x: 0, y: 0 };
  const points = new Map(); // 누르고 있는 손가락
  let tap = null; // 지금 누르기가 톡인지
  let lastTap = null;

  const stage = () => ({ width: stageEl.clientWidth, height: stageEl.clientHeight });
  const base = () => fitSize({ width: img.naturalWidth, height: img.naturalHeight }, stage());
  const ready = () => img.naturalWidth > 0 && stageEl.clientWidth > 0 && stageEl.clientHeight > 0;
  // 확대는 transform: scale 대신 그림의 실제 크기를 바꾼다. iPhone은 scale로 키우면 흐리게 그릴 때가 있다
  function draw() {
    if (!ready()) return;
    const s = stage();
    const b = base();
    view = clampView(view, b, s);
    const w = b.width * view.scale;
    const h = b.height * view.scale;
    Object.assign(img.style, {
      width: `${w}px`, height: `${h}px`, maxWidth: 'none',
      transform: `translate(${(s.width - w) / 2 + view.x}px, ${(s.height - h) / 2 + view.y}px)`,
    });
  }
  const at = (e) => {
    const r = stageEl.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  const zoom = (factor, from, to = from) => {
    if (!ready()) return;
    view = zoomAt(view, factor, from, to, base(), stage());
    draw();
  };
  const middle = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const spread = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y);

  stageEl.addEventListener('pointerdown', (e) => {
    const p = at(e);
    points.set(e.pointerId, p);
    try { stageEl.setPointerCapture(e.pointerId); } catch { /* 이미 뗀 손가락이면 잡을 것이 없다 */ }
    tap = points.size === 1 ? { ...p, time: e.timeStamp } : null;
  });
  stageEl.addEventListener('pointermove', (e) => {
    if (!points.has(e.pointerId)) return;
    const before = [...points.values()];
    const prev = points.get(e.pointerId);
    const p = at(e);
    points.set(e.pointerId, p);
    if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) > TAP_MOVE) tap = null;
    if (points.size === 1) zoom(1, prev, p);
    else {
      const after = [...points.values()];
      const d = spread(before);
      zoom(d > 0 ? spread(after) / d : 1, middle(before), middle(after));
    }
  });
  const lift = (e) => {
    if (!points.delete(e.pointerId)) return;
    const t = tap;
    tap = null;
    if (e.type !== 'pointerup' || !t || e.timeStamp - t.time > TAP_MS) { lastTap = null; return; }
    if (lastTap && e.timeStamp - lastTap.time < DOUBLE_MS && Math.hypot(t.x - lastTap.x, t.y - lastTap.y) < DOUBLE_DIST) {
      lastTap = null;
      zoom(view.scale > 1 ? 1 / view.scale : TAP_ZOOM, t);
    } else lastTap = { x: t.x, y: t.y, time: e.timeStamp };
  };
  stageEl.addEventListener('pointerup', lift);
  stageEl.addEventListener('pointercancel', lift);
  stageEl.addEventListener('gesturestart', (e) => e.preventDefault()); // iOS가 페이지를 확대하지 않게 한 번 더 막는다
  img.addEventListener('load', draw);
  if (win.ResizeObserver) new win.ResizeObserver(draw).observe(stageEl);
  draw();
}
