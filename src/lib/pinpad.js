// 숫자판. 버튼은 한 번만 그리고, 눌릴 때는 pointerdown으로 바로 받아 점과 안내만 바꾼다.
// (눌릴 때마다 판을 새로 그리면 빠르게 누른 다음 키의 click이 사라져 입력이 씹혀요)
//
// 자릿수를 아는 경우(length나 choices): 마지막 자리를 누르면 확인 버튼 없이 바로 검사한다.
// 자릿수를 모르는 경우(예전에 정한 PIN): min자리부터 누를 때마다 조용히 맞춰 보고, 맞으면 바로 끝낸다.
//   아직 덜 누른 것일 수 있어서 틀렸다는 말은 max자리를 채우거나 확인을 눌렀을 때만 한다.
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LAST_DOT_MS = 90; // 마지막 점이 채워지는 게 보이도록 검사 결과를 이만큼은 늦춘다

// 판이 닫힌 직후, 닫은 그 손가락의 click이 뒤 화면을 누르지 않게 버린다. 새로 누르면 바로 푼다
const GHOST_MS = 400;
function swallowClick(doc) {
  const stop = (e) => { if (e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const off = () => { clearTimeout(timer); doc.removeEventListener('click', stop, true); doc.removeEventListener('pointerdown', off, true); };
  const timer = setTimeout(off, GHOST_MS);
  doc.addEventListener('click', stop, true);
  doc.addEventListener('pointerdown', off, true);
}

// check(pin, { probe })는 { ok, msg, stop }을 돌려준다. probe에서 stop이면 입력을 비우고 msg를 보인다.
export function pinPad({ root, title, hint = '', cancelable = false, check, min = 4, max = 6, length = 0, choices = null }) {
  return new Promise((resolve) => {
    let pin = ''; let busy = false; let done = false; let noProbe = false;
    let len = length || choices?.[0] || 0; // 0이면 자릿수를 모른다
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', cancelable ? 'x' : '', '0', 'b'];
    const keyLabel = { b: '⌫', x: '취소' };
    const keyName = { b: '지우기', x: '취소' };
    root.hidden = false;
    root.innerHTML = `<div class="lockbox"><div class="lk-head"><div class="t-title2">${escHtml(title)}</div>
      ${choices ? `<div class="segmented" role="tablist" aria-label="PIN 자릿수">${choices.map((n) => `<button type="button" class="seg" role="tab" data-len="${n}">${n}자리</button>`).join('')}</div>` : ''}
      <div class="t-footnote" data-role="msg" role="status">${escHtml(hint)}</div><div class="pindots" data-role="dots" role="img"></div></div>
      <div class="pinpad">${keys.map((k) => k === '' ? '<span></span>' : `<button type="button" data-k="${k}"${keyName[k] ? ` class="fn" aria-label="${keyName[k]}"` : ''}>${keyLabel[k] || k}</button>`).join('')}</div>
      ${len ? '' : '<button type="button" class="btn btn-filled btn-lg" data-k="ok" disabled>확인</button>'}</div>`;
    const msgEl = root.querySelector('[data-role=msg]');
    const dotsEl = root.querySelector('[data-role=dots]');
    const okBtn = root.querySelector('[data-k=ok]');
    const drawDots = () => {
      dotsEl.innerHTML = Array.from({ length: len || max }, (_, i) => `<i class="${!len && i >= min ? 'opt' : ''}"></i>`).join('');
      root.querySelectorAll('[data-len]').forEach((b) => b.setAttribute('aria-selected', String(Number(b.dataset.len) === len)));
    };
    const sync = () => {
      [...dotsEl.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
      dotsEl.setAttribute('aria-label', `입력한 자리 ${pin.length}`);
      if (okBtn) okBtn.disabled = pin.length < min || busy;
    };
    const say = (text, isError = false) => { msgEl.textContent = text; msgEl.classList.toggle('is-error', isError); };
    const finish = (v) => {
      if (done) return;
      done = true;
      root.removeEventListener('pointerdown', onDown); root.removeEventListener('click', onClick); root.removeEventListener('touchstart', onTouch);
      root.removeEventListener('pointerup', onUp); root.removeEventListener('pointercancel', onUp);
      swallowClick(root.ownerDocument);
      root.hidden = true; root.innerHTML = ''; resolve(v);
    };
    const fail = (msg) => { pin = ''; noProbe = false; say(msg || '', true); sync(); };
    const submit = async () => {
      if (pin.length < (len || min) || busy) return;
      busy = true; sync();
      const [r] = await Promise.all([check(pin, { probe: false }), new Promise((ok) => setTimeout(ok, LAST_DOT_MS))]);
      if (done) return;
      busy = false;
      if (r.ok) finish(pin); else fail(r.msg);
    };
    const probe = async () => {
      const tried = pin;
      const r = await check(tried, { probe: true });
      if (done) return;
      if (r.ok) finish(tried);
      else if (r.stop && !busy) fail(r.msg);
    };
    const press = (k) => {
      if (busy) return;
      if (k === 'x') { finish(null); return; }
      if (k === 'ok') { submit(); return; }
      const top = len || max;
      if (k === 'b') {
        // 조용히 맞춰 본 뒤 지우고 다시 누르는 식으로 횟수 제한 없이 시도하지 못하게, 이번 입력에서는 그만 맞춰 본다
        if (!len && pin.length >= min) noProbe = true;
        pin = pin.slice(0, -1);
      } else if (pin.length < top) pin += k;
      say(hint); sync();
      if (k === 'b') return;
      if (pin.length === top) submit();
      else if (!len && pin.length >= min && !noProbe) probe();
    };
    const choose = (n) => { if (busy || n === len) return; len = n; pin = ''; say(hint); drawDots(); sync(); };
    const act = (el) => { if (el.dataset.len) choose(Number(el.dataset.len)); else press(el.dataset.k); };
    const target = (e) => e.target.closest?.('[data-k],[data-len]');
    let lastDownAt = 0;
    const onDown = (e) => {
      const el = target(e);
      if (!el) return;
      if (e.cancelable) e.preventDefault(); // 길게 눌러 선택·확대되는 것을 막는다
      lastDownAt = Date.now();
      // 취소는 손을 뗄 때 닫는다. 누르자마자 닫으면 같은 손가락의 touchstart와 click이 뒤 화면으로 가서, 그 자리의 버튼이 눌린다
      if (el.dataset.k === 'x') { cancelling = el; return; }
      act(el);
    };
    let cancelling = null;
    const onUp = (e) => {
      const el = cancelling;
      cancelling = null;
      if (!el || e.type !== 'pointerup') return;
      const at = root.ownerDocument.elementFromPoint?.(e.clientX, e.clientY);
      if (!at || el.contains(at)) act(el); // 누른 채 밖으로 밀어내면 취소하지 않는다
    };
    // 마지막 자리에서 판이 바로 사라지므로, 손을 뗄 때 생기는 click이 뒤 화면의 버튼을 누르지 않게 막는다
    const onTouch = (e) => { if (target(e) && e.cancelable) e.preventDefault(); };
    // 보조 기능(VoiceOver 등)이나 키보드로 누르면 pointerdown 없이 click만 온다
    const onClick = (e) => {
      const el = target(e);
      if (el && e.detail === 0 && Date.now() - lastDownAt > 400) act(el);
    };
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    root.addEventListener('touchstart', onTouch, { passive: false });
    root.addEventListener('click', onClick);
    drawDots(); sync();
  });
}
