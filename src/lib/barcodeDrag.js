import { dropIndex } from './detailLayout.js';

// 쿠폰 상세의 바코드 칸 끌어서 옮기기. 손잡이(.grip)를 끌면 칸이 손가락을 따라오고 나머지 칸이 비켜난다.
// 놓을 자리를 실제 화면 그대로 보며 고르게, 홈 영역과 달리 접지 않는다. 화면 끝에 닿으면 저절로 스크롤한다.
const EDGE = 90;
const SPEED = 9;

export function attachBarcodeDrag({ onStart, onDrop }) {
  let drag = null;

  function place() {
    const { el, all, boxes, from, base, shift } = drag;
    const last = boxes.at(-1);
    const min = boxes[0].top - boxes[from].top;
    const max = last.top + last.height - boxes[from].top - boxes[from].height;
    const dy = Math.max(min, Math.min(max, drag.clientY + window.scrollY - base));
    drag.to = dropIndex(boxes, from, dy);
    all.forEach((b, i) => {
      let y = 0;
      if (b === el) y = dy;
      else if (i > from && i <= drag.to) y = -shift;
      else if (i < from && i >= drag.to) y = shift;
      b.style.transform = `translateY(${y}px)`;
    });
  }

  function autoScroll() {
    if (!drag) return;
    const dir = drag.clientY < EDGE ? -1 : drag.clientY > window.innerHeight - EDGE ? 1 : 0;
    // 누르자마자 움직이지 않게, 손가락이 실제로 움직인 뒤에만 스크롤한다
    if (dir && drag.moved) {
      const before = window.scrollY;
      window.scrollBy(0, dir * SPEED);
      if (window.scrollY !== before) place();
    }
    drag.raf = requestAnimationFrame(autoScroll);
  }

  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { root, el, all, from, to, raf } = drag;
    drag = null;
    cancelAnimationFrame(raf);
    root.classList.remove('is-moving');
    el.classList.remove('is-held');
    all.forEach((b) => { b.style.transform = ''; });
    onDrop(e.type === 'pointerup' ? to : from, from);
  }

  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.dblock .grip')?.closest('.dblock');
    if (!el || drag || e.button > 0) return;
    const root = el.parentElement;
    const all = [...root.children];
    const before = el.getBoundingClientRect().top;
    onStart();
    root.classList.add('is-moving');
    el.classList.add('is-held');
    const boxes = all.map((b) => { const r = b.getBoundingClientRect(); return { top: r.top + window.scrollY, height: r.height }; });
    const from = all.indexOf(el);
    const gap = parseFloat(getComputedStyle(root).rowGap) || 0;
    // 상자에서 떨어지며 칸이 조금 밀리는 만큼 빼서, 누른 순간 손잡이가 손가락 밑에 그대로 있게 한다
    const base = e.clientY + boxes[from].top - before;
    drag = { id: e.pointerId, root, el, all, boxes, from, to: from, base, shift: boxes[from].height + gap, clientY: e.clientY, startY: e.clientY, moved: false };
    place();
    drag.raf = requestAnimationFrame(autoScroll);
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.clientY = e.clientY;
    if (Math.abs(e.clientY - drag.startY) > 6) drag.moved = true;
    place();
  });
  document.addEventListener('pointerup', finish);
  document.addEventListener('pointercancel', finish);
}
