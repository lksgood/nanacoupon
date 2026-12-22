// 앱 관리자용: 화면 크기 값을 모든 화면 맨 위에 반투명하게 띄운다. 틀어진 화면과 값이 캡처 한 장에 같이 담긴다.
// 누르기는 뒤 화면으로 지나가고(app.css의 pointer-events:none), 겹치기만 해서 앱 화면의 자리는 바꾸지 않는다.
import { measureEdges, screenReport } from './appShell.js';

export const HUD_MS = 500;

export function createScreenHud(win = window) {
  let el = null; let timer = 0; let edges = null;
  const draw = () => {
    if (!el) return;
    const text = screenReport(win, edges);
    if (el.textContent !== text) el.textContent = text;
  };
  // 재려고 칸을 넣었다 빼는 일은 켤 때와 화면 크기가 바뀔 때만 한다. 반 초마다 하면 재는 일이 화면을 건드릴 수 있다
  const resized = () => { edges = measureEdges(win); draw(); };
  return {
    show(on) {
      if (on === !!el) { draw(); return; }
      if (!on) {
        win.clearInterval(timer);
        win.removeEventListener('resize', resized);
        el.remove(); el = null;
        return;
      }
      el = win.document.createElement('div');
      el.id = 'screen-hud';
      el.setAttribute('aria-hidden', 'true');
      win.document.body.appendChild(el);
      win.addEventListener('resize', resized);
      // iPhone은 화면이 밀려도 알려 주지 않을 때가 있어서 주기적으로 다시 읽는다
      timer = win.setInterval(draw, HUD_MS);
      resized();
    },
  };
}
