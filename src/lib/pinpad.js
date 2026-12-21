// 숫자판. 버튼은 한 번만 그리고, 눌릴 때는 pointerdown으로 바로 받아 점과 확인 버튼만 바꾼다.
// (눌릴 때마다 판을 새로 그리면 빠르게 누른 다음 키의 click이 사라져 입력이 씹혀요)
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function pinPad({ root, title, hint = '', cancelable = false, check, min = 4, max = 6 }) {
  return new Promise((resolve) => {
    let pin = ''; let busy = false;
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', cancelable ? 'x' : '', '0', 'b'];
    root.hidden = false;
    root.innerHTML = `<div class="lockbox"><div class="lk-head"><div class="t-title2">${escHtml(title)}</div><div class="t-footnote" data-role="msg">${escHtml(hint)}</div>
      <div class="pindots" data-role="dots">${Array.from({ length: max }, (_, i) => `<i class="${i >= min ? 'opt' : ''}"></i>`).join('')}</div></div>
      <div class="pinpad">${keys.map((k) => k === '' ? '<span></span>' : `<button type="button" data-k="${k}" aria-label="${k === 'b' ? '지우기' : k === 'x' ? '취소' : k}">${k === 'b' ? '⌫' : k === 'x' ? '취소' : k}</button>`).join('')}</div>
      <button type="button" class="btn btn-filled btn-lg btn-block" data-k="ok" disabled>확인</button></div>`;
    const msgEl = root.querySelector('[data-role=msg]');
    const dots = [...root.querySelectorAll('[data-role=dots] i')];
    const okBtn = root.querySelector('[data-k=ok]');
    const sync = () => {
      dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
      root.querySelector('[data-role=dots]').setAttribute('aria-label', `입력한 자리 ${pin.length}`);
      okBtn.disabled = !(pin.length >= min && !busy);
    };
    const finish = (v) => {
      root.removeEventListener('pointerdown', onDown); root.removeEventListener('click', onClick);
      root.hidden = true; root.innerHTML = ''; resolve(v);
    };
    const submit = async () => {
      if (pin.length < min || busy) return;
      busy = true; sync();
      const r = await check(pin);
      busy = false;
      if (r.ok) { finish(pin); return; }
      pin = ''; msgEl.textContent = r.msg || ''; sync();
    };
    const press = (k) => {
      if (busy) return;
      if (k === 'x') { finish(null); return; }
      if (k === 'ok') { submit(); return; }
      if (k === 'b') pin = pin.slice(0, -1);
      else if (pin.length < max) pin += k;
      msgEl.textContent = hint; sync();
    };
    let lastDownAt = 0;
    const onDown = (e) => {
      const k = e.target.closest?.('[data-k]')?.dataset.k;
      if (!k) return;
      if (e.cancelable) e.preventDefault(); // 길게 눌러 선택·확대되는 것과 뒤따르는 click을 막는다
      lastDownAt = Date.now();
      press(k);
    };
    // 보조 기능(VoiceOver 등)이나 키보드로 누르면 pointerdown 없이 click만 온다
    const onClick = (e) => {
      const k = e.target.closest?.('[data-k]')?.dataset.k;
      if (!k) return;
      if (e.detail === 0 && Date.now() - lastDownAt > 400) press(k);
    };
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('click', onClick);
    sync();
  });
}
