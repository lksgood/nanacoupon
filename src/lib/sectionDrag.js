// 홈 영역 끌어서 옮기기. 손잡이(.grip)를 누르면 영역들이 제목 줄로 접히고(.is-sorting), 놓은 자리를 onDrop으로 알려 준다.
// 끄는 동안 DOM을 갈아 끼우면 iOS에서 터치가 끊기므로, 그동안 화면을 다시 그리지 않게 onStart/onDrop으로 알린다.
export function attachSectionDrag({ onStart, onDrop }) {
  let drag = null;

  function place(clientY) {
    const { el, all, step, from } = drag;
    const r = el.getBoundingClientRect();
    const last = all.length - 1;
    const y = drag.y + clientY - (r.top + r.height / 2);
    drag.y = Math.max(-from * step - 12, Math.min((last - from) * step + 12, y));
    drag.to = Math.max(0, Math.min(last, from + Math.round(drag.y / step)));
    all.forEach((s, i) => {
      let dy = 0;
      if (s === el) dy = drag.y;
      else if (i > from && i <= drag.to) dy = -step;
      else if (i < from && i >= drag.to) dy = step;
      s.style.transform = `translateY(${dy}px)`;
    });
  }

  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { root, el, all, from, to } = drag;
    drag = null;
    root.classList.remove('is-sorting');
    el.classList.remove('is-held');
    all.forEach((s) => { s.style.transform = ''; });
    onDrop(el.dataset.sec, e.type === 'pointerup' ? to : from, from);
  }

  document.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest?.('.hsec .grip');
    if (!grip || drag || e.button > 0) return;
    const el = grip.closest('.hsec');
    const root = el.parentElement;
    const all = [...root.querySelectorAll(':scope > .hsec')];
    if (all.length < 2) return;
    onStart();
    root.classList.add('is-sorting');
    el.classList.add('is-held');
    drag = { id: e.pointerId, root, el, all, from: all.indexOf(el), to: 0, y: 0, step: all[1].offsetTop - all[0].offsetTop };
    place(e.clientY);
  });
  document.addEventListener('pointermove', (e) => { if (drag && e.pointerId === drag.id) place(e.clientY); });
  document.addEventListener('pointerup', finish);
  document.addEventListener('pointercancel', finish);
}
