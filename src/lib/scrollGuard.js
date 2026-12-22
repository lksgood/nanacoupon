// 떠 있는 화면(창, 시트, 전체 화면, 잠금)을 밀 때 뒤 페이지가 같이 움직이지 않게 막는다.
// 뒤 페이지는 스스로 스크롤되지 않지만(src/lib/appShell.js), 떠 있는 화면에서 민 손가락이 뒤로 넘어가지 않게 한 번 더 막는다.
// 떠 있는 화면 안에서 스스로 스크롤되는 칸(길어진 시트)은 그 칸이 움직일 수 있는 동안만 둔다.

// finger: 손가락이 움직인 거리(위로 밀면 음수). 그 방향으로 더 스크롤할 수 있는 칸이 root 안에 있는지
export function canScrollInside(target, root, finger) {
  for (let el = target; el && el !== root; el = el.parentElement) {
    const room = el.scrollHeight - el.clientHeight;
    if (room <= 1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
    if (finger < 0 ? el.scrollTop < room - 1 : el.scrollTop > 0) return true;
  }
  return false;
}

export function guardScroll(root) {
  let y = 0;
  let inside = null; // 한 번 밀기 시작하면 손을 뗄 때까지 같은 판단을 쓴다
  root.addEventListener('touchstart', (e) => { y = e.touches[0].clientY; inside = null; }, { passive: true });
  root.addEventListener('touchmove', (e) => {
    const finger = e.touches[0].clientY - y;
    if (inside === null && finger !== 0) inside = e.touches.length === 1 && canScrollInside(e.target, root, finger);
    if (!inside && e.cancelable) e.preventDefault();
  }, { passive: false });
}
