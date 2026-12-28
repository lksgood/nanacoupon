import '@fontsource/jua/latin-400.css';
import '@fontsource/jua/korean-400.css';
import '@fontsource/gowun-dodum/latin-400.css';
import '@fontsource/gowun-dodum/korean-400.css';
import './tokens.css';
import './app.css';
import zxingWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

import { ERASE_PHRASE, matchesPhrase } from './lib/erase.js';
import { db, getSetting, setSetting, clearLocalData, markAllUnsent, wasErased, rememberErase } from './lib/db.js';
import {
  boxClassFor, compareByExpiry, matchesQuery, isExpiring, parseThreshold, THRESHOLD_MIN, THRESHOLD_MAX, createCoupon, updateCoupon,
  trashCoupon, restoreCoupon, purgeCoupon, purgeExpiredTrash, listCoupons,
} from './lib/coupons.js';
import { daysLeft, urgency, formatDday, formatDate, formatExpiry, formatDay, hourLabel, trashDueText, isValidDateStr, parseLooseDate } from './lib/dates.js';
import { CATEGORIES, categoryOf, categoryIcon, categoryLine, pictureFields, showsIcon, usedCategories } from './lib/categories.js';
import { normalizeOrder, moveSection } from './lib/homeOrder.js';
import { listCount } from './lib/listCount.js';
import { attachSectionDrag } from './lib/sectionDrag.js';
import { codeKey, findSameCoupon, findSamePhoto } from './lib/duplicate.js';
import { DETAIL_BLOCKS, barcodeIndex, afterFor } from './lib/detailLayout.js';
import { attachBarcodeDrag } from './lib/barcodeDrag.js';
import { recognizeText } from './lib/ocr.js';
import { parseCoupon } from './lib/ocrParse.js';
import { ocrRunningText, ocrFailedText } from './lib/ocrNote.js';
import { autoCategory, useRules } from './lib/shops.js';
import { changedRules, cleanRuleEdits, mergeRules, readGiftRule, readNewWords, readShopRule, readWords, ruleTitle } from './lib/shopRules.js';
import { currentRules, keepRules } from './lib/ruleStore.js';
import shippedRules from './shop-rules.json';
import { ruleFormHtml, ruleRowsHtml } from './lib/rulesPanel.js';
import { decideOwner } from './lib/account.js';
import { refreshAdmin, rememberedAdmin } from './lib/admin.js';
import { createScreenHud } from './lib/screenHud.js';
import { createUsagePanel } from './lib/usagePanel.js';
import { pinPad as pinPadImpl } from './lib/pinpad.js';
import { isValidPin, newSalt, hashPin, verifyPin, shouldLock, cooldownLeft, MAX_TRIES, PIN_MIN, PIN_MAX, PIN_LENGTHS } from './lib/lock.js';
import { initBarcode, detectBarcode, groupDigits, canStretchBarcode } from './lib/barcode.js';
import { shrinkImage, decode, toImageData, cropSquare, cropBarcode, sha256Hex, MAX_BYTES } from './lib/image.js';
import * as fb from './lib/firebase.js';
import { releases } from './lib/releaseNotes.js';
import { cleanEdits, mergeNotes, nextVersion, readNote, withMark, TITLE_MAX, TEXT_MAX } from './lib/noteEdits.js';
import { findUpdate, applyUpdate, CHECK_EVERY_MS } from './lib/appUpdate.js';
import { syncNow, needsSync, pendingCount, lastSyncAt } from './lib/syncRunner.js';
import { tidyServer } from './lib/tombstones.js';
import { fetchPhoto, movePhotos, stopMovingPhotos, forgetStorageProblem, photoCounts, storageProblem, problemText } from './lib/photoStore.js';
import { liftField, lockPage, scrollToTop } from './lib/appShell.js';
import { storageText } from './lib/storageText.js';
import { suggestProductRegion, findParts, partAt, squareAround } from './lib/product.js';
import { guardScroll } from './lib/scrollGuard.js';
import { zoomable } from './lib/imageZoom.js';

const $app = document.getElementById('app');
const $overlay = document.getElementById('overlay');
const $toast = document.getElementById('toast');

const state = {
  tab: 'home',
  view: null, // { type:'detail', id } | { type:'form', draft, queue, index }
  query: '',
  filter: 'all',
  category: '', // 홈에서 골라 보는 카테고리. 비면 모두
  coupons: [],
  settings: { threshold: 7, showFav: true, showExp: true, homeOrder: normalizeOrder(null) },
  user: null,
  adminTab: 'usage', // 앱 관리자 화면에서 보던 탭
  admin: false, // 앱 관리자인지. 보여 줄지만 정하고, 권한은 서버 규칙이 막는다
  gate: 'loading', // loading | login | denied | app
  syncing: false,
  syncError: '',
  imagesPending: 0,
  photos: null, // Storage에 올린 사진 수 { total, stored, unsent, problem }
  lastSync: null,
  pending: 0,
  persisted: null,
  loginError: '',
  noteEdits: {}, // 앱 관리자가 고친 업데이트 노트
  rules: { edits: {}, status: '' }, // 앱 관리자가 고친 분류 기준. status는 관리 화면에서 받는 중('loading')이나 못 받음('failed')
  update: null, // 새 버전이 나왔으면 그 번호
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BUILD_LABEL = `${formatDate(__BUILD__.slice(0, 10))}${__BUILD__.slice(10)}`;
const ico = (name, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function toast(msg) {
  $toast.textContent = msg;
  $toast.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.remove('show'), 2200);
}

/* ---------- 이미지 URL 캐시 ---------- */
const urlCache = new Map();
async function thumbUrl(imageId) {
  if (!imageId) return null;
  if (urlCache.has(`t:${imageId}`)) return urlCache.get(`t:${imageId}`);
  const row = await db.images.get(imageId);
  if (!row?.thumb) return null;
  const u = URL.createObjectURL(row.thumb);
  urlCache.set(`t:${imageId}`, u);
  return u;
}
async function hydrateImages(root = document) {
  const nodes = [...root.querySelectorAll('img[data-thumb]')];
  await Promise.all(nodes.map(async (img) => {
    const u = await thumbUrl(img.dataset.thumb);
    if (u) img.src = u;
    else img.replaceWith(Object.assign(document.createElement('div'), { className: 'img-slot', textContent: '이미지' }));
  }));
}

// 이미지가 깨져 보이면 한 번 다시 만들어 붙인다(iOS가 오래된 임시 주소를 버리는 경우 대비)
document.addEventListener('error', async (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || img.dataset.healed) return;
  img.dataset.healed = '1';
  if (img.dataset.thumb) {
    urlCache.delete(`t:${img.dataset.thumb}`);
    const u = await thumbUrl(img.dataset.thumb);
    if (u) img.src = u;
  } else if (img.dataset.barcode) {
    const c = state.coupons.find((x) => x.id === state.view?.id);
    if (c) { const k = barcodeKey(c); const u = barcodeCache.get(k); if (u) URL.revokeObjectURL(u); barcodeCache.delete(k); hydrateBarcode(); }
  } else if (img.closest('.prodpick')) {
    const d = state.view?.draft;
    const blob = d?.newThumb || d?.thumb;
    if (blob) { d.thumbUrl = URL.createObjectURL(blob); img.src = d.thumbUrl; }
    else if (state.view?.editId) {
      const cid = state.coupons.find((x) => x.id === state.view.editId)?.imageId;
      urlCache.delete(`t:${cid}`);
      const u = await thumbUrl(cid);
      if (u) { d.thumbUrl = u; img.src = u; }
    }
  }
}, true);

/* ---------- 앱 잠금 ---------- */
// 숫자판을 띄우고 PIN을 받는다. check(pin)이 {ok, msg}를 돌려주고, ok면 pin을 돌려준다. 취소하면 null.
const $lock = document.createElement('div');
$lock.id = 'lock'; $lock.hidden = true;
document.body.appendChild($lock);
[$overlay, $lock].forEach(guardScroll);
const pinPad = (opts) => pinPadImpl({ root: $lock, min: PIN_MIN, max: PIN_MAX, ...opts });

let lockTries = 0; let lockFailAt = null; let lockOpen = false;
// 자릿수를 저장하지 않던 때 정한 PIN은 한 번 맞게 누르면 자릿수를 기억해, 다음부터 그 자리에서 바로 확인한다
async function rememberPinLength(pin) {
  if (state.settings.lockLen === pin.length) return;
  state.settings.lockLen = pin.length; await setSetting('lockLen', pin.length);
}
async function lockNow() {
  if (!state.settings.lockHash || lockOpen) return;
  lockOpen = true;
  const pin = await pinPad({
    title: '나나쿠폰', hint: 'PIN을 눌러 주세요', length: state.settings.lockLen,
    check: async (p, { probe }) => {
      const left = cooldownLeft(lockTries, lockFailAt, Date.now());
      if (left > 0) return { ok: false, stop: true, msg: `${Math.ceil(left / 1000)}초 뒤에 다시 해 보세요` };
      if (await verifyPin(p, state.settings.lockSalt, state.settings.lockHash)) { lockTries = 0; lockFailAt = null; return { ok: true }; }
      if (probe) return { ok: false };
      lockTries += 1; lockFailAt = Date.now();
      return { ok: false, msg: lockTries >= MAX_TRIES ? '여러 번 틀렸어요. 잠시 뒤에 해 보세요' : 'PIN이 달라요' };
    },
  });
  lockOpen = false;
  await rememberPinLength(pin);
}
async function verifyCurrentPin(title) {
  const pin = await pinPad({ title, hint: '지금 쓰는 PIN을 눌러 주세요', cancelable: true, length: state.settings.lockLen,
    check: async (p) => (await verifyPin(p, state.settings.lockSalt, state.settings.lockHash)) ? { ok: true } : { ok: false, msg: 'PIN이 달라요' } });
  if (pin) await rememberPinLength(pin);
  return pin;
}
async function setNewPin() {
  const first = await pinPad({ title: '새 PIN', hint: '쓸 숫자를 눌러 주세요', cancelable: true, choices: PIN_LENGTHS, check: async (pin) => ({ ok: isValidPin(pin) }) });
  if (!first) return false;
  const again = await pinPad({ title: 'PIN 한 번 더', hint: '같은 PIN을 다시 눌러 주세요', cancelable: true, length: first.length, check: async (pin) => pin === first ? { ok: true } : { ok: false, msg: '처음 누른 PIN과 달라요' } });
  if (!again) return false;
  const salt = newSalt();
  state.settings.lockSalt = salt; state.settings.lockHash = await hashPin(first, salt); state.settings.lockLen = first.length;
  await setSetting('lockSalt', salt); await setSetting('lockHash', state.settings.lockHash); await setSetting('lockLen', first.length);
  return true;
}
const LOCK_DELAYS = [[0, '바로'], [60, '1분 뒤'], [300, '5분 뒤'], [1800, '30분 뒤']];
let hiddenAt = null;

/* ---------- 설정/데이터 로드 ---------- */
async function loadSettings() {
  const s = state.settings;
  s.threshold = await getSetting('threshold', 7);
  s.showFav = await getSetting('showFav', true);
  s.showExp = await getSetting('showExp', true);
  s.homeOrder = normalizeOrder(await getSetting('homeOrder', null), await getSetting('expFirst', false)); // expFirst는 v0.5까지 쓰던 설정
  s.lockHash = await getSetting('lockHash', '');
  s.lockSalt = await getSetting('lockSalt', '');
  s.lockLen = await getSetting('lockLen', 0); // PIN 자릿수. 0이면 모름(자릿수를 저장하기 전에 정한 PIN)
  s.lockDelay = await getSetting('lockDelay', 60); // 초
  s.notifOn = await getSetting('notifOn', false);
  s.notifHour = await getSetting('notifHour', 9);
  s.pushToken = await getSetting('pushToken', '');
  s.screenHud = await getSetting('screenHud', false); // 관리자: 화면 크기 값 띄우기
  state.lastSync = await lastSyncAt();
}
async function reload() {
  state.coupons = await listCoupons();
  state.pending = await pendingCount();
}
async function afterChange() {
  await reload();
  render();
  scheduleSync();
}
let syncTimer;
function scheduleSync() {
  if (!state.user) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 1200);
}
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);
}
// 등록·수정 화면을 동기화가 다시 그리면 적고 있던 글자가 사라진다. 그 화면에는 동기화 표시가 없으니 건너뛴다
const renderAfterSync = () => { if (state.view?.type !== 'form') render(); };
// 앱을 열거나 돌아왔을 때. 올릴 것도 받을 까닭도 없으면 서버에 가지 않고, 못 올린 사진만 이어서 올린다
async function autoSync() {
  if (!state.user || erasing) return;
  if (await needsSync(state.user.uid)) await runSync();
  else if (navigator.onLine) {
    // 바꾼 것이 없어도 하루에 한 번은 다른 폰에서 모두 지웠는지 본다. 올릴 사진이 있으면 올리기 전에 꼭 본다
    const due = Math.abs(Date.now() - await getSetting('eraseCheckAt', 0)) > ERASE_CHECK_MS || (await photoCounts()).unsent > 0;
    try { if (due && await leaveIfErased()) return; } catch (e) { console.warn('erase check', e); return; }
    await moveToStorage();
  }
}
// 평소에는 바뀐 쿠폰을 서버에 백업만 하고, manual=true면 다른 기기에서 바뀐 것까지 받는다.
// manual=true면 결과를 토스트로 알려 준다(설정의 "지금 동기화")
async function runSync(manual = false) {
  if (!state.user) { if (manual) toast('로그인하면 동기화돼요'); return; }
  if (erasing) return;
  if (state.syncing) { if (manual) toast('이미 동기화 중이에요'); return; }
  if (!navigator.onLine) { if (manual) toast('인터넷에 연결돼 있지 않아요'); return; }
  state.syncing = true;
  state.syncError = '';
  const hadNone = (await db.coupons.count()) === 0; // 새로 설치했거나 비운 폰이면 끝난 뒤 불러온 결과를 알려 준다
  if (manual) { toast('동기화 중…'); await forgetStorageProblem(); }
  renderAfterSync();
  let verified = null;
  try {
    if (await leaveIfErased()) { state.syncing = false; return; }
    const r = await withTimeout(syncNow(state.user.uid, { uploadOnly: !manual }), 60000);
    verified = r.verified;
    state.imagesPending = r.pendingImages || 0;
    if (r.failed?.length) state.syncError = `${r.failed.length}건을 동기화하지 못했어요 (${r.failed[0].error})`;
    if (hadNone && r.pulled > 0) {
      const lines = [`쿠폰 ${r.pulled}개를 불러왔어요.`];
      if (r.pendingImages) lines.push(`이미지 ${r.pendingImages}개는 아직 받는 중이에요. 잠시 뒤 설정에서 다시 동기화해 보세요.`);
      if (r.failed?.length) lines.push(`${r.failed.length}건은 받지 못했어요 (${r.failed[0].error}).`);
      noticeDialog({ title: '내 쿠폰을 불러왔어요', message: lines.join(' ') });
    } else if (manual) toast(r.failed?.length ? '일부를 동기화하지 못했어요' : `동기화했어요 (받기 ${r.pulled}, 올리기 ${r.pushed})`);
  } catch (e) {
    const code = e?.code || e?.message || 'error';
    state.syncError = e?.code === 'permission-denied' ? '허용되지 않은 계정이에요' : `동기화에 실패했어요 (${code})`;
    if (manual) toast(state.syncError);
    console.warn('sync failed', e);
  }
  state.syncing = false;
  state.lastSync = await lastSyncAt();
  await reload();
  await refreshPhotoCounts();
  renderAfterSync();
  moveToStorage(verified);
}
async function refreshPhotoCounts() {
  state.photos = { ...(await photoCounts()), problem: await storageProblem() };
}
// 쿠폰 동기화가 끝난 뒤 뒤에서 돈다. 설정 화면을 보고 있을 때만 숫자를 새로 그린다
let tidying = Promise.resolve();
let erasing = false; // 모두 지우는 중에는 서버에 아무것도 새로 올리지 않는다
async function moveToStorage(verified) {
  if (!state.user || erasing) return;
  const { uid } = state.user;
  try {
    await movePhotos(uid);
    await refreshPhotoCounts();
  } catch (e) { console.warn('photo move failed', e); }
  if (verified && state.user?.uid === uid && !erasing) {
    tidying = tidyServer(uid, verified).catch((e) => console.warn('tidy failed', e));
    await tidying;
  }
  if (state.tab === 'settings' && (!state.view || state.view.type === 'account')) render();
}

/* ---------- 도우미 ---------- */
function noticeDialog({ title, message, ok = '확인' }) {
  $overlay.innerHTML = `<div class="overlay-scrim center"><div class="alert" role="alertdialog" aria-modal="true">
    <div class="al-body"><div class="al-title">${esc(title)}</div><div class="al-msg">${esc(message)}</div></div>
    <div class="al-actions"><button data-r="1">${esc(ok)}</button></div></div></div>`;
  $overlay.onclick = (e) => { if (e.target.closest('button[data-r]')) closeOverlay(); };
}
function confirmDialog({ title, message, ok = '확인', destructive = false }) {
  return new Promise((resolve) => {
    $overlay.innerHTML = `<div class="overlay-scrim center"><div class="alert" role="alertdialog" aria-modal="true">
      <div class="al-body"><div class="al-title">${esc(title)}</div><div class="al-msg">${esc(message)}</div></div>
      <div class="al-actions"><button data-r="0">취소</button><button data-r="1" class="${destructive ? 'is-destructive' : ''}">${esc(ok)}</button></div></div></div>`;
    $overlay.onclick = (e) => {
      const b = e.target.closest('button[data-r]');
      if (!b && e.target.closest('.alert')) return;
      $overlay.innerHTML = '';
      $overlay.onclick = null;
      resolve(b?.dataset.r === '1');
    };
  });
}
// 목록에서 하나 고르기. options는 [값, 이름] 목록이고, 바깥을 누르거나 취소하면 undefined를 돌려준다.
function pickDialog({ title, options, value }) {
  return new Promise((resolve) => {
    $overlay.innerHTML = `<div class="overlay-scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grabber"></div><div class="sh-title">${esc(title)}</div>
      <ul class="list is-inset picklist" role="radiogroup">${options.map(([v, label], i) => `<li><button class="row" role="radio" aria-checked="${v === value}" data-i="${i}"><span>${esc(label)}</span>${v === value ? `<span class="trail">${ico('check')}</span>` : ''}</button></li>`).join('')}</ul>
      <button class="btn btn-bordered btn-block mt" data-i="-1">취소</button></div></div>`;
    // 긴 목록은 지금 고른 것이 가운데 보이게 연다
    const list = $overlay.querySelector('.picklist');
    const on = list.querySelector('[aria-checked="true"]');
    if (on) list.scrollTop = on.offsetTop - list.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
    $overlay.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b && e.target.closest('.sheet')) return;
      closeOverlay();
      resolve(options[Number(b?.dataset.i ?? -1)]?.[0]);
    };
  });
}
// 숫자 하나 입력받기. parse(글자)가 null이면 창을 닫지 않고 error를 보여 준다. 취소하면 null.
function numberDialog({ title, message, value, unit, parse, error }) {
  return new Promise((resolve) => {
    $overlay.innerHTML = `<div class="overlay-scrim top"><form class="alert" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
      <div class="al-body"><div class="al-title">${esc(title)}</div><div class="al-msg" data-role="msg" role="status">${esc(message)}</div>
      <label class="textfield numfield"><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" value="${esc(value)}" aria-label="${esc(title)}"><span>${esc(unit)}</span></label></div>
      <div class="al-actions"><button type="button" data-r="0">취소</button><button type="submit">확인</button></div></form></div>`;
    const input = $overlay.querySelector('input');
    input.focus(); input.select(); // 누른 순간에 바로 해야 iOS가 숫자 키보드를 띄운다
    $overlay.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const n = parse(input.value);
      if (n === null) {
        const m = $overlay.querySelector('[data-role=msg]');
        m.textContent = error; m.classList.add('is-error');
        input.closest('.textfield').classList.add('is-error'); input.focus(); input.select();
        return;
      }
      closeOverlay(); resolve(n);
    };
    $overlay.onclick = (e) => {
      if (!e.target.closest('[data-r="0"]') && e.target.closest('.alert')) return;
      closeOverlay(); resolve(null);
    };
  });
}
// 되돌릴 수 없는 일을 하기 전에 정해진 문장을 직접 적게 한다. 문장이 맞아야 버튼이 눌린다. 취소하면 false.
function phraseDialog({ title, message, phrase, ok }) {
  return new Promise((resolve) => {
    $overlay.innerHTML = `<div class="overlay-scrim top is-tall"><form class="alert is-wide" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
      <div class="al-body"><div class="al-title">${esc(title)}</div>${message.map((m) => `<div class="al-msg">${esc(m)}</div>`).join('')}
      <div class="al-msg">지우려면 아래 칸에 <b class="phrase">${esc(phrase)}</b>라고 적어 주세요.</div>
      <label class="textfield phrasefield"><input type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="${esc(phrase)}" aria-label="확인 문장"></label></div>
      <div class="al-actions"><button type="button" data-r="0">취소</button><button type="submit" class="is-destructive" disabled>${esc(ok)}</button></div></form></div>`;
    const input = $overlay.querySelector('input');
    const submit = $overlay.querySelector('[type=submit]');
    input.focus(); // 누른 순간에 바로 해야 iOS가 키보드를 띄운다
    // 한글은 조합하는 동안에도 input이 오고, 끝날 때만 오는 자판도 있어서 둘 다 본다
    const check = () => { submit.disabled = !matchesPhrase(input.value, phrase); };
    input.addEventListener('input', check);
    input.addEventListener('compositionend', check);
    $overlay.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      if (!matchesPhrase(input.value, phrase)) return;
      closeOverlay(); resolve(true);
    };
    $overlay.onclick = (e) => {
      if (!e.target.closest('[data-r="0"]')) return; // 적던 중에 바깥을 잘못 눌러도 닫지 않는다
      closeOverlay(); resolve(false);
    };
  });
}
async function setThreshold(n) {
  state.settings.threshold = n;
  await setSetting('threshold', n); await syncPushSettings(); render();
}
const closeOverlay = () => {
  if ($overlay.contains(document.activeElement)) document.activeElement.blur(); // 적던 칸을 먼저 떠나야 '적는 중' 표시가 남지 않는다
  $overlay.innerHTML = ''; $overlay.onclick = null;
};

function couponMeta(c) {
  const d = daysLeft(c.expiryDate);
  return { d, u: urgency(d), label: formatDday(d) };
}
function ddayPill(c) {
  const { u, label } = couponMeta(c);
  return u === 'none' ? '' : `<span class="dday is-${u}">${esc(label)}</span>`;
}
// 목록에 보일 그림: 고른 아이콘이나 상품 사진
function thumbImg(c, cls = '') {
  if (showsIcon(c)) return categoryIcon(c.category);
  return c.imageId ? `<img class="${cls}" data-thumb="${esc(c.imageId)}" alt="" draggable="false">` : `<div class="img-slot">${ico('gift', 'ico--lg')}</div>`;
}

/* ---------- 화면: 홈 ---------- */
// 즐겨찾기 사진 카드: 위는 큰 상품 사진, 아래 색 칸에 글자
function favCardHtml(c) {
  return `<button class="favcard ${boxClassFor(c)}" data-action="open" data-id="${esc(c.id)}" aria-label="${esc([c.issuer, c.productName, formatExpiry(c.expiryDate), couponMeta(c).label].filter(Boolean).join(', '))}">
    <span class="pic">${thumbImg(c)}${ddayPill(c)}</span>
    <span class="txt"><span class="brand">${esc(c.issuer)}</span><span class="name">${esc(c.productName)}</span><span class="date">${esc(formatExpiry(c.expiryDate))}</span></span></button>`;
}
function couponBoxHtml(c) {
  return `<button class="couponbox ${boxClassFor(c)}" data-action="open" data-id="${esc(c.id)}">
    <div class="thumbwrap"><div class="thumb">${thumbImg(c)}</div>${c.isFavorite ? `<span class="favmark" role="img" aria-label="즐겨찾기">${ico('star', 'ico--filled')}</span>` : ''}</div>
    <div class="txt"><div class="brand">${esc(c.issuer)}</div><div class="name">${esc(c.productName)}</div><div class="date">${esc(formatExpiry(c.expiryDate))}</div></div>
    ${ddayPill(c)}</button>`;
}
// 만료 임박 티켓: 왼쪽에 남은 날을 크게. 3일 이하는 빨강, 그 뒤는 노랑
function ticketHtml(c) {
  const { d, u } = couponMeta(c);
  return `<button class="ticket ${u === 'urgent' ? 'is-urgent' : ''}" data-action="open" data-id="${esc(c.id)}">
    <span class="stub">${d === 0 ? '<b>오늘</b>끝나요' : `<b>${d}일</b>남았어요`}</span>
    <span class="main"><span class="pic${showsIcon(c) ? ` is-icon ${boxClassFor(c)}` : ''}">${thumbImg(c)}</span>
      <span class="txt"><span class="brand">${esc(c.issuer)}</span><span class="name">${esc(c.productName)}</span><span class="date">${esc(formatExpiry(c.expiryDate))}</span></span></span></button>`;
}
function expiringHtml(items, next) {
  if (items.length) return `<div class="pad stack">${items.map(ticketHtml).join('')}</div>`;
  return `<div class="noexp">${state.settings.threshold}일 안에 끝나는 쿠폰이 없어요.${next ? `<br>가장 빠른 쿠폰은 <b>${esc(next.productName)}, ${esc(couponMeta(next).label)}</b>예요.` : ''}</div>`;
}
const SECTION_TITLES = { fav: '즐겨찾기', exp: '만료 임박', all: '전체 쿠폰' };
const ALL_PREVIEW = 5; // 전체 쿠폰 아래에 다른 영역이 있을 때 먼저 보여 주는 개수
const GRIP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8.5" cy="5.5" r="2"/><circle cx="15.5" cy="5.5" r="2"/><circle cx="8.5" cy="12" r="2"/><circle cx="15.5" cy="12" r="2"/><circle cx="8.5" cy="18.5" r="2"/><circle cx="15.5" cy="18.5" r="2"/></svg>';
function homeSectionHtml(key, { aside = '', body, movable }) {
  const title = SECTION_TITLES[key];
  return `<section class="hsec" data-sec="${key}" aria-label="${title}"><div class="hsec-head">${key === 'exp' ? ico('clock') : ''}<h2>${title}</h2><span class="aside">${aside}</span>${movable
    ? `<button class="grip" aria-label="${title} 영역 옮기기. 위아래 화살표 키로도 옮겨요">${GRIP_ICON}</button>` : ''}</div><div class="hsec-body">${body}</div></section>`;
}
function installBanner() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return '';
  return `<div class="card banner" style="background:var(--box-lemon)"><div class="t-headline">홈 화면에 추가해 주세요</div>
    <div class="t-footnote" style="color:var(--ink)">Safari 공유 버튼에서 "홈 화면에 추가"를 누르고, 그 아이콘으로 열어야 쿠폰이 안전하게 저장돼요. 브라우저 탭에서는 쿠폰을 등록하지 말아 주세요.</div></div>`;
}
// 검색칸 아래 영역. 글자를 칠 때는 입력칸을 그대로 두고 이 부분만 다시 그려요(한글 조합이 끊기지 않게).
function homeBodyHtml() {
  const s = state.settings;
  const active = state.coupons.filter((c) => c.status === 'active').sort((a, b) => compareByExpiry(a, b));
  const q = state.query;
  const searching = q.trim().length > 0;
  const expiring = active.filter((c) => isExpiring(c, s.threshold));
  const favs = active.filter((c) => c.isFavorite);
  let list = active.filter((c) => matchesQuery(c, q));
  if (state.filter === 'soon') list = list.filter((c) => isExpiring(c, s.threshold));
  const cats = usedCategories(active);
  const cat = cats.some((x) => x.key === state.category) ? state.category : ''; // 마지막 쿠폰을 쓰면 고른 카테고리도 풀린다
  if (cat) list = list.filter((c) => c.category === cat);

  const [countAll, countShown] = listCount(active.length, list.length, { filtered: state.filter !== 'all' || !!cat, searching });
  const shown = {
    fav: s.showFav && favs.length > 0 && !searching,
    exp: s.showExp && active.length > 0 && !searching,
    all: true,
  };
  const keys = s.homeOrder.filter((k) => shown[k]);
  const cut = keys.at(-1) !== 'all' && !state.showAll && list.length > ALL_PREVIEW;
  const parts = {
    fav: () => ({ aside: '만료 임박순', body: `<div class="scrollrow inset">${favs.map(favCardHtml).join('')}</div>` }),
    exp: () => ({ aside: expiring.length ? `${expiring.length}개` : '', body: expiringHtml(expiring, active.find((c) => daysLeft(c.expiryDate) >= 0 && c.expiryDate)) }),
    all: () => ({ aside: `${countAll}${countShown ? ` <span class="nw">${countShown}</span>` : ''}`, body: `<div class="pad"><div class="segmented" role="tablist"><button class="seg" role="tab" data-action="filter" data-f="all" aria-selected="${state.filter === 'all' && !cat}">전체</button><button class="seg" role="tab" data-action="filter" data-f="soon" aria-selected="${state.filter === 'soon'}">임박</button></div></div>${cats.length ? `
    <div class="catchips" role="group" aria-label="카테고리로 골라 보기">${cats.map((x) => `<button class="catchip" data-action="cat" data-k="${x.key}" aria-pressed="${x.key === cat}">${categoryIcon(x.key)}${x.label}</button>`).join('')}</div>` : ''}
    <div class="pad mt stack">${list.length ? (cut ? list.slice(0, ALL_PREVIEW) : list).map(couponBoxHtml).join('') : emptyHtml(searching, active.length, cat)}${cut ? `<button class="btn btn-bordered btn-block" data-action="show-all">${list.length}개 모두 보기</button>` : ''}</div>` }),
  };
  const syncNote = state.user && (state.syncError || state.pending)
    ? `<div class="t-caption1 pad" style="margin-top:6px">${state.syncError ? ico('alert', 'ico--sm') + ' 동기화 필요' : `올리지 않은 변경 ${state.pending}건`}</div>` : '';
  return `${syncNote}<div id="hsecs">${keys.map((k) => homeSectionHtml(k, { ...parts[k](), movable: keys.length > 1 })).join('')}</div>`;
}
function homeHtml() {
  const q = state.query;
  return `<div class="navbar is-large"><span class="nb-title">나나쿠폰</span></div>
    ${installBanner()}
    <div class="pad"><label class="searchbar">${ico('search', 'ico--sm')}<input id="q" type="search" placeholder="쿠폰 이름, 업체명으로 찾기" aria-label="쿠폰 검색" value="${esc(q)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><button class="btn btn-plain${q ? '' : ' hidden'}" id="q-clear" data-action="clear-q" aria-label="지우기" style="min-width:44px;margin-right:-8px">${ico('close', 'ico--sm')}</button></label></div>
    <div id="homebody">${homeBodyHtml()}</div>`;
}
function emptyHtml(searching, total, cat) {
  if (searching) return `<div class="empty"><div class="t-title3">찾는 쿠폰이 없어요</div><div class="t-footnote">다른 이름으로 찾아 보세요.</div></div>`;
  if (total) return `<div class="empty"><div class="t-title3">임박한 쿠폰이 없어요</div><div class="t-footnote">${state.settings.threshold}일 안에 끝나는 ${cat ? `${categoryOf(cat).label} ` : ''}쿠폰이 없어요.</div></div>`;
  return `<div class="empty">${ico('gift')}<div class="t-title3">아직 쿠폰이 없어요</div><div class="t-footnote">아래 "추가"를 눌러 캡처한 쿠폰을 골라 보세요.</div></div>`;
}

/* ---------- 화면: 휴지통 ---------- */
function trashHtml() {
  const rows = state.coupons.filter((c) => c.status === 'trashed').sort((a, b) => b.trashedAt - a.trashedAt);
  const body = rows.length ? `<div class="trash-note">쿠폰을 30일 동안 보관해요. 그 뒤에는 완전히 지워져서 되돌릴 수 없어요.</div><ul class="list is-inset">${rows.map((c) => {
    const used = c.trashReason === 'used';
    const due = trashDueText(c.trashedAt);
    const line = (label, value) => `<span class="sub tline"><span class="tlabel">${label}</span><span>${value}</span></span>`;
    return `<li class="row is-link trash-row"><button data-action="open" data-id="${esc(c.id)}"><span class="what"><span class="tname">${esc(c.productName)}</span>
      <span class="sub tstate ${used ? 'is-used' : 'is-del'}"><span class="tmark">${ico(used ? 'check' : 'trash', 'ico--sm')}${formatDay(c.trashedAt)} ${used ? '사용 완료' : '삭제'}</span></span>
      ${line('유효기간', `<span class="nw">${isValidDateStr(c.expiryDate) ? formatExpiry(c.expiryDate) : '없음'}</span>`)}${due ? line('완전 삭제', `<span class="nw">${due.day}</span> <span class="nw">(${due.left})</span>`) : ''}</span>
      ${ico('chevron-right', 'ico--sm')}</button></li>`; }).join('')}</ul>`
    : `<div class="empty">${ico('trash')}<div class="t-title3">휴지통이 비어 있어요</div><div class="t-footnote">사용 완료하거나 삭제한 쿠폰이 여기로 와요.</div></div>`;
  return `<div class="navbar is-large"><span class="nb-title">휴지통</span></div>${body}`;
}

/* ---------- 화면: 설정 ---------- */
function notifSection(s, standalone) {
  let body;
  if (!fb.pushKeyReady) body = `<li class="row"><span>만료 알림<span class="sub">서버 준비가 끝나면 켤 수 있어요</span></span></li>`;
  else if (!standalone) body = `<li class="row"><span>만료 알림<span class="sub">홈 화면에 추가한 앱에서만 켤 수 있어요</span></span></li>`;
  else body = `${toggleRow('notifOn', '이 폰에서 알림 받기', s.notifOn)}
    <li class="row clickable" data-action="notif-hour"><span>알림 시각</span><span class="trail">${hourLabel(s.notifHour)} ${ico('chevron-right', 'ico--sm')}</span></li>`;
  return `<div class="section-header">만료 알림</div><ul class="list is-inset">${body}</ul>
    <div class="section-footer">만료 ${s.threshold}일 전과 만료 당일, 정한 시각에 알려요. 알림을 켠 폰마다 따로 정해요. 알림 기준 일수는 위의 임박 기준을 따라가요.</div>`;
}
async function setPush(on) {
  const s = state.settings;
  if (on) {
    const r = await fb.enablePush(state.user.uid, { hour: s.notifHour, threshold: s.threshold });
    if (r.error) {
      toast(r.error === 'denied' ? '알림이 막혀 있어요. 설정 앱에서 나나쿠폰 알림을 허용해 주세요' : r.error === 'unsupported' ? '이 환경에서는 알림을 켤 수 없어요' : '알림을 켜지 못했어요');
      return;
    }
    s.notifOn = true; s.pushToken = r.token;
    await setSetting('notifOn', true); await setSetting('pushToken', r.token);
    toast('알림을 켰어요');
  } else {
    await turnOffPush();
    toast('알림을 껐어요');
  }
}
async function turnOffPush() {
  const s = state.settings;
  await fb.disablePush(state.user.uid, s.pushToken);
  s.notifOn = false; s.pushToken = '';
  await setSetting('notifOn', false); await setSetting('pushToken', '');
}
async function syncPushSettings() {
  const s = state.settings;
  if (!s.notifOn || !s.pushToken || !state.user) return;
  try { await fb.updatePush(state.user.uid, s.pushToken, { hour: s.notifHour, threshold: s.threshold }); } catch (e) { console.warn('push update', e); }
}
function toggleRow(key, label, on) {
  return `<li class="row"><span>${esc(label)}</span><span class="trail"><button class="toggle" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="toggle" data-key="${key}"></button></span></li>`;
}
// 사진을 Storage에 올리고 다시 받아서 확인한 수
function photoRow() {
  const p = state.photos;
  if (!p?.total && !p?.problem) return '';
  const sub = p.problem ? `${problemText(p.problem.code)} (${p.problem.code}). 이 폰의 사진은 그대로 있어요.`
    : p.stored < p.total ? '동기화할 때마다 이어서 올려요' : ''; // 다 올렸으면 숫자만 보여 준다
  return `<li class="row"><span>사진 저장소(Storage)${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</span><span class="trail" style="white-space:nowrap">${p.stored}/${p.total}장</span></li>`;
}
// 앱 관리자에게만 보이는 화면. 설정 맨 위 '앱 관리자'를 누르면 열린다. 항목을 더할 때는 ADMIN_TABS와 adminHtml에 넣고, 서버를 쓰는 기능을 더할 때는 firestore.rules에서도 isAdmin()으로 막는다
function adminSection() {
  return `<ul class="list is-inset"><li class="row clickable" role="button" data-action="admin"><span>앱 관리자<span class="sub">사용량, 분류 기준, 화면 크기 값</span></span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li></ul>`;
}
const ADMIN_TABS = [['usage', '사용량'], ['rules', '분류 기준'], ['screen', '화면 크기 값']];
function adminHtml() {
  const body = state.adminTab === 'screen'
    ? `<ul class="list is-inset">${toggleRow('screenHud', '화면 크기 값 띄우기', state.settings.screenHud)}</ul>
    <div class="section-footer">켜면 어느 화면에서나 맨 위에 값이 떠요. 화면이 틀어지면 그대로 캡처해 주세요. 이 폰에만 적용돼요.</div>`
    : state.adminTab === 'rules' ? rulesTabHtml()
    : '<div class="pad" id="usage-panel"></div>';
  return { top: backBar('앱 관리자'), body: `<div class="admin-tabs" role="tablist" aria-label="앱 관리자 탭">${ADMIN_TABS.map(([id, label]) => `<button role="tab" aria-selected="${state.adminTab === id}" data-action="admin-tab" data-tab="${id}">${label}</button>`).join('')}</div>${body}` };
}
// 분류 기준 탭. 옛 기준 위에 고치지 않게, 서버의 지금 기준을 받은 다음에만 고칠 수 있다
const shippedEdits = cleanRuleEdits(shippedRules.items); // 마지막 업데이트로 나간 기준. 되돌리면 이것으로 돌아간다
const SHIPPED_WHEN = `v${__VERSION__} · ${BUILD_LABEL}`; // 고친 기준은 앱을 만들기 바로 전에 담는다
function rulesTabHtml() {
  const { edits, status } = state.rules;
  if (status === 'loading') return '<div class="empty"><div class="spinner" role="status" aria-label="불러오는 중"></div></div>';
  if (status === 'failed') return '<div class="empty"><div class="t-title3">기준을 불러오지 못했어요</div><div class="t-footnote">인터넷 연결을 확인하고 다시 눌러 주세요.</div><button class="btn btn-bordered" data-action="rule-reload">다시 불러오기</button></div>';
  return ruleRowsHtml(edits, shippedEdits, SHIPPED_WHEN);
}
const rulesOpen = () => state.view?.type === 'admin' && state.adminTab === 'rules';
function applyRules(edits) {
  state.rules = { edits, status: '' };
  useRules(edits);
}
async function openRules() {
  state.rules.status = 'loading';
  render();
  try {
    const { items, updatedAt } = await withTimeout(fb.fetchShopRules(), 20000);
    const edits = cleanRuleEdits(items);
    applyRules(edits);
    await keepRules(edits, updatedAt);
  } catch (e) {
    console.warn('shop rules', e);
    state.rules.status = 'failed';
  }
  if (rulesOpen()) render();
}
// 저장하고 목록을 그 자리에서 다시 그린다. 스크롤과 찾던 말은 그대로 둔다
async function saveRule(key, item, done) {
  const edits = cleanRuleEdits(await withTimeout(fb.saveShopRule(key, item), 20000));
  applyRules(edits);
  await keepRules(edits, Date.now());
  if (rulesOpen()) {
    const at = $app.querySelector(':scope > .screen')?.scrollTop || 0;
    const q = document.getElementById('rule-q')?.value || '';
    await render();
    const input = document.getElementById('rule-q');
    if (input) { input.value = q; filterRules(q); }
    const el = $app.querySelector(':scope > .screen');
    if (el) el.scrollTop = at;
  }
  toast(done);
}
const ruleSaveError = (e) => (e?.code === 'permission-denied' ? '앱 관리자만 고칠 수 있어요.' : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
function filterRules(q) {
  const want = q.replace(/\s/g, '').toLowerCase();
  let any = false;
  document.querySelectorAll('.rule-group').forEach((g) => {
    let shown = false;
    g.querySelectorAll('[data-find]').forEach((r) => { const hit = r.dataset.find.replace(/\s/g, '').includes(want); r.classList.toggle('hidden', !hit); shown ||= hit; });
    g.classList.toggle('hidden', !shown);
    any ||= shown;
  });
  document.getElementById('rule-none')?.classList.toggle('hidden', any);
}
// 기준 하나 고치기. key가 없으면 추가이고, kind가 'gift'면 상품권, 'words'면 상품 낱말, 아니면 업체
function openRuleEditor(key, kind) {
  const rules = mergeRules(state.rules.edits);
  const rule = key ? rules.find((r) => r.key === key) : null;
  if (key && !rule) return;
  $overlay.innerHTML = ruleFormHtml(rule, kind, !!rule && changedRules(state.rules.edits, shippedEdits).includes(key) && (rule.state !== 'added' || !!shippedEdits[key]) && !shippedEdits[key]?.deleted);
  const form = $overlay.querySelector('form');
  form.querySelector('.al-actions').onmousedown = (e) => e.preventDefault(); // 업데이트 노트 창과 같은 까닭
  const say = (m) => { form.querySelector('[data-role=msg]').textContent = m; };
  const buttons = form.querySelectorAll('button');
  let busy = false;
  async function send(k, item, done) {
    busy = true; say('');
    buttons.forEach((b) => { b.disabled = true; });
    try {
      await saveRule(k, item, done);
      if (form.isConnected) closeOverlay();
    } catch (e) {
      console.warn('rule save', e);
      busy = false;
      buttons.forEach((b) => { b.disabled = false; });
      say(ruleSaveError(e));
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    const f = Object.fromEntries(new FormData(form));
    const r = rule?.gift || (!rule && kind === 'gift') ? readGiftRule({ name: rule?.gift, ...f }, { rules, key })
      : rule?.name || (!rule && !kind) ? readShopRule({ name: rule?.name, ...f }, { rules, key })
        : rule ? readWords(f.words, { rules, key }) : readNewWords(f, { rules });
    if (r.error) { say(r.error); return; }
    // 바꾼 것이 없으면 저장하지 않는다. 저장하면 앱을 업데이트해도 이 기준은 옛것으로 남는다
    if (rule && Object.entries(r.item).every(([k, v]) => JSON.stringify(v) === JSON.stringify(rule[k]))) { closeOverlay(); return; }
    send(key || r.key, r.item, rule ? '기준을 고쳤어요' : kind ? `${kind === 'gift' ? '상품권' : '상품 낱말'}을 추가했어요` : `${f.name.trim()} 업체를 추가했어요`);
  };
  $overlay.onclick = (e) => {
    const b = e.target.closest('[data-r]');
    if (!b || busy) return;
    if (b.dataset.r === '0') { closeOverlay(); return; }
    if (b.dataset.r === 'undo') { send(key, shippedEdits[key] || null, '마지막 업데이트로 되돌렸어요'); return; }
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 지우기'; return; }
    send(key, rule.state === 'added' ? null : { deleted: true }, rule.gift ? '상품권을 지웠어요' : `${ruleTitle(rule)}${rule.name ? ' 업체를' : '을'} 지웠어요`);
  };
}
async function quickRule(key, item, done) {
  try { await saveRule(key, item, done); } catch (e) { console.warn('rule save', e); toast(ruleSaveError(e)); }
}
const usagePanel = createUsagePanel({ overlay: $overlay, closeOverlay, source: fb });
const usageOpen = () => state.gate === 'app' && state.view?.type === 'admin' && state.adminTab === 'usage';
function settingsHtml() {
  const s = state.settings;
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const storageRow = `<li class="row clickable" role="button" data-action="storage"><span>내 저장 공간</span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li>`;
  const account = !fb.firebaseConfigured
    ? `<li class="row"><span>동기화<span class="sub">서버 설정이 아직 없어요. 이 폰에만 저장돼요.</span></span></li>${storageRow}`
    : state.user
      ? `<li class="row clickable" role="button" data-action="account"><span>구글 계정</span><span class="trail">${state.syncError ? `${ico('alert', 'ico--sm')} 동기화 필요 ` : ''}${ico('chevron-right', 'ico--sm')}</span></li>${storageRow}`
      : `<li class="row clickable" data-action="login"><span>구글로 로그인</span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li>${storageRow}`;
  return `<div class="navbar is-large"><span class="nb-title">설정</span></div>
    ${state.admin ? adminSection() : ''}
    <ul class="list is-inset${state.admin ? ' is-apart' : ''}"><li class="row clickable" data-action="notes"><span>버전과 업데이트 노트<span class="sub">빌드 ${esc(BUILD_LABEL)}</span></span><span class="trail">v${esc(__VERSION__)} ${ico('chevron-right', 'ico--sm')}</span></li></ul>
    <div class="section-header">계정 / 디바이스</div><ul class="list is-inset">${account}</ul>
    <div class="section-header">만료 임박</div><ul class="list is-inset"><li class="row"><span>임박 기준</span><span class="trail"><div class="stepper"><button data-action="thr" data-d="-1" aria-label="빼기">${ico('minus', 'ico--sm')}</button><button class="val" data-action="thr-input" aria-label="임박 기준 ${s.threshold}일, 눌러서 직접 입력">${s.threshold}일</button><button data-action="thr" data-d="1" aria-label="더하기">${ico('plus', 'ico--sm')}</button></div></span></li></ul>
    ${state.user ? notifSection(s, standalone) : ''}
    <div class="section-header">홈 화면</div><ul class="list is-inset">${toggleRow('showFav', '즐겨찾기 보이기', s.showFav)}${toggleRow('showExp', '만료 임박 보이기', s.showExp)}</ul>
    <div class="section-footer">숨겨도 쿠폰은 전체 목록에 그대로 있어요. 순서는 홈에서 제목 오른쪽 손잡이를 끌어 바꿔요. 이 설정은 이 폰에만 적용돼요.</div>
    <div class="section-header">앱 잠금</div><ul class="list is-inset">${s.lockHash
      ? `<li class="row clickable" data-action="lock-delay"><span>잠그는 시점<span class="sub">앱을 나갔다 돌아왔을 때</span></span><span class="trail">${esc((LOCK_DELAYS.find((d) => d[0] === s.lockDelay) || LOCK_DELAYS[1])[1])} ${ico('chevron-right', 'ico--sm')}</span></li>
         <li class="row clickable" data-action="lock-change"><span>PIN 바꾸기</span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li>
         <li class="row clickable" data-action="lock-off"><span>앱 잠금 끄기</span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li>`
      : `<li class="row clickable" data-action="lock-on"><span>앱 잠금 켜기<span class="sub">PIN ${PIN_LENGTHS.join('자리 또는 ')}자리</span></span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li>`}</ul>
    <div class="section-footer">화면을 가리는 잠금이에요. 폰에 저장된 이미지 파일 자체를 암호화하지는 않아요. PIN을 잊으면 앱을 지우고 다시 로그인해야 해요.</div>
    <div class="section-header">정보</div><ul class="list is-inset"><li class="row is-link"><a href="./privacy.html"><span>개인정보 처리방침</span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></a></li></ul>`;
}

/* ---------- 화면: 구글 계정 ---------- */
function accountHtml() {
  const sync = state.syncing ? '동기화 중…' : state.syncError ? esc(state.syncError) : state.lastSync ? `마지막 동기화 <span class="nw">${formatDay(state.lastSync)}</span> <span class="nw">${new Date(state.lastSync).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}</span>` : '아직 동기화 전';
  return { top: backBar('구글 계정'), body: `<ul class="list is-inset">
      <li class="row clickable" role="button" data-action="account-menu"><span style="min-width:0;overflow-wrap:anywhere">${esc(state.user.email)}<span class="sub">${sync}</span></span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li>
      <li class="row"><span>아직 올리지 않은 변경</span><span class="trail">${state.pending}건</span></li>
      ${state.imagesPending ? `<li class="row"><span>이미지를 아직 못 받은 쿠폰<span class="sub">다른 폰에서 올리면 받아져요. 필요 없으면 지워도 돼요.</span></span><span class="trail">${state.imagesPending}개</span></li>` : ''}
      ${photoRow()}
      <li class="row clickable" data-action="sync"><span>지금 동기화</span><span class="trail">${ico('chevron-right', 'ico--sm')}</span></li></ul>` };
}

/* ---------- 화면: 내 저장 공간 ---------- */
function storageHtml() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return { top: backBar('내 저장 공간'), body: `<ul class="list is-inset">
      <li class="row"><span>앱 데이터 보호<span class="sub">${state.persisted === true ? '켜짐 (브라우저가 함부로 지우지 않아요)' : state.persisted === false ? '꺼짐 (공간이 부족하면 지워질 수 있어요)' : '확인 중'}</span></span></li>
      <li class="row"><span>사용량</span><span class="trail">${storageText(state.usage)}</span></li>
      <li class="row"><span>홈 화면 앱으로 실행 중</span><span class="trail">${standalone ? '예' : '아니요'}</span></li></ul>
    <div class="section-footer">사용량은 이 앱이 쓰는 양 / 쓸 수 있는 한도예요.<br>앱 아이콘을 지우면 이 폰의 쿠폰도 사라져요. 로그인해 두면 같은 구글 계정으로 다시 불러올 수 있어요.</div>` };
}
// 화면을 열 때마다 사용량을 다시 잰다
async function openStorage() {
  state.view = { type: 'storage' };
  render(); scrollTop();
  try { state.usage = await navigator.storage?.estimate?.(); } catch { return; }
  if (state.view?.type === 'storage') render();
}

/* ---------- 화면: 업데이트 노트 ---------- */
function notesHtml() {
  const items = mergeNotes(releases, state.noteEdits).map((r) => `<div class="section-header"><span>v${esc(r.version)}${r.version === __VERSION__ ? ' · 현재 버전' : ''} <small class="nw">${esc(formatDate(r.date))}</small></span>${state.admin ? `<button class="btn btn-bordered btn-sm" data-action="note-edit" data-v="${esc(r.version)}" aria-label="v${esc(r.version)} 수정">수정</button>` : ''}</div>
    <ul class="list is-inset"><li class="row"><span><b>${esc(r.title)}</b>${r.changes.map((c) => `<span class="sub">· ${esc(c)}</span>`).join('')}</span></li></ul>`).join('');
  return { top: backBar('업데이트 노트'), body: `<div class="section-footer">현재 버전 v${esc(__VERSION__)} · 빌드 ${esc(BUILD_LABEL)}</div>
    ${state.admin ? '<div class="pad"><button class="btn btn-bordered btn-block" data-action="note-add">새 버전 추가</button></div>' : ''}${items || '<div class="empty"><div class="t-title3">기록이 아직 없어요</div></div>'}` };
}
const redrawNotes = () => { if (state.view?.type === 'notes') render(); };
// 화면을 열 때마다 고친 것을 한 번 받는다. 못 받으면 폰에 남은 것이나 앱에 든 노트를 그대로 보여 준다
async function loadNoteEdits() {
  state.noteEdits = cleanEdits(await getSetting('noteEdits', {}));
  redrawNotes();
  if (!state.user || !navigator.onLine) return;
  const { uid } = state.user;
  try {
    const items = cleanEdits(await withTimeout(fb.fetchNoteEdits(), 20000));
    if (state.user?.uid !== uid) return;
    await keepNoteEdits(items);
  } catch (e) { console.warn('note edits', e); }
}
async function keepNoteEdits(items) {
  const changed = JSON.stringify(items) !== JSON.stringify(state.noteEdits);
  state.noteEdits = items;
  await setSetting('noteEdits', items);
  if (changed) redrawNotes();
}
// 앱 관리자: 업데이트 노트 고치기, 새 버전 추가, 지우기. version이 없으면 새 버전
function openNoteEditor(version) {
  const notes = mergeNotes(releases, state.noteEdits);
  const old = notes.find((r) => r.version === version);
  if (version && !old) return;
  const isNew = !old;
  const heading = isNew ? '새 버전 추가' : `v${version} 수정`;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  $overlay.innerHTML = `<div class="overlay-scrim center note-scrim"><form class="alert is-wide noteform" role="dialog" aria-modal="true" aria-label="${esc(heading)}" novalidate>
    <div class="al-body"><div class="al-title">${esc(heading)}</div>
    ${isNew ? `<div class="field"><span class="lbl">버전</span><label class="textfield"><input name="version" inputmode="decimal" autocomplete="off" maxlength="11" value="${esc(nextVersion(notes[0]?.version))}" aria-label="버전"></label></div>` : ''}
    <div class="field"><span class="lbl">날짜</span><label class="textfield"><input name="date" type="date" value="${esc(old?.date || today)}" aria-label="날짜"></label></div>
    <div class="field"><span class="lbl">제목</span><label class="textfield"><input name="title" autocomplete="off" maxlength="${TITLE_MAX}" value="${esc(old?.title)}" aria-label="제목"></label></div>
    <div class="field"><span class="lbl">바뀐 내용 (줄마다 한 가지)</span><label class="texteditor"><textarea name="text" rows="4" maxlength="${TEXT_MAX}" aria-label="바뀐 내용">${esc(old?.changes.join('\n'))}</textarea></label></div>
    <div class="al-msg is-error" data-role="msg" role="alert"></div></div>
    <div class="al-actions"><button type="button" data-r="0">취소</button>${isNew ? '' : '<button type="button" class="is-destructive" data-r="del">지우기</button>'}<button type="submit">저장</button></div></form></div>`;
  const form = $overlay.querySelector('form');
  // 아래 버튼을 눌러도 적던 칸을 떠나지 않게 한다. 떠나면 창이 가운데로 내려가서 누른 것이 빗나갈 수 있다
  form.querySelector('.al-actions').onmousedown = (e) => e.preventDefault();
  const say = (m) => { form.querySelector('[data-role=msg]').textContent = m; };
  let busy = false;
  async function send(v, item, done) {
    busy = true; say('');
    form.querySelectorAll('.al-actions button').forEach((b) => { b.disabled = true; });
    try {
      const items = cleanEdits(await withTimeout(fb.saveNoteEdit(v, withMark(releases, v, item)), 20000));
      if (form.isConnected) closeOverlay();
      await keepNoteEdits(items);
      toast(done);
    } catch (e) {
      console.warn('note save', e);
      busy = false;
      form.querySelectorAll('.al-actions button').forEach((b) => { b.disabled = false; });
      say(e?.code === 'permission-denied' ? '앱 관리자만 고칠 수 있어요.' : '저장하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    const f = Object.fromEntries(new FormData(form));
    const r = readNote({ ...f, version: isNew ? f.version : version }, { isNew, versions: notes.map((n) => n.version) });
    if (r.error) { say(r.error); return; }
    // 바꾼 것이 없으면 저장하지 않는다. 저장하면 앱에 든 노트가 바뀌어도 이 글이 계속 이긴다
    if (old && JSON.stringify(r.item) === JSON.stringify({ date: old.date, title: old.title, changes: old.changes })) { closeOverlay(); return; }
    send(r.version, r.item, isNew ? `v${r.version} 노트를 추가했어요` : `v${r.version} 노트를 고쳤어요`);
  };
  $overlay.onclick = (e) => {
    const b = e.target.closest('[data-r]');
    if (!b || busy) return; // 적던 중에 바깥을 잘못 눌러도 닫지 않는다
    if (b.dataset.r === '0') { closeOverlay(); return; }
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 지우기'; return; }
    send(version, { deleted: true }, `v${version} 노트를 지웠어요`);
  };
}

/* ---------- 화면: 상세 ---------- */
async function detailHtml(id) {
  const c = state.coupons.find((x) => x.id === id);
  if (!c) return { top: backBar('쿠폰 상세'), body: '<div class="empty"><div class="t-title3">쿠폰을 찾을 수 없어요</div></div>' };
  const { u, label } = couponMeta(c);
  const trashed = c.status === 'trashed';
  const badge = u === 'none' ? '' : `<span class="dday is-${u}" style="font-size:var(--fs-sub);padding:4px 11px 2px;border-width:2px">${esc(label)}</span>`;
  const barcodeBlock = (c.barcodeRegion || c.displayMode === 'full') && c.imageId
    ? `<img class="barcode-img" data-action="barcode-full" data-id="${esc(c.id)}" data-barcode="${esc(c.imageId)}" ${barcodeCache.get(barcodeKey(c)) ? `src="${barcodeCache.get(barcodeKey(c))}"` : ''} alt="쿠폰 바코드">`
    : c.barcodeValue ? '' : `<div class="t-footnote">바코드 이미지가 없어요. 번호만 있어요.</div>`;
  const box = `barcode-box ${boxClassFor(c)}`;
  // 바코드를 뺀 나머지 칸. 바코드는 이 쿠폰에 저장한 자리(barcodeAfter)에, 옮긴 적이 없으면 상품 이름 아래에 끼워 넣는다
  const blocks = {
    info: `<div class="dblock ${box}" data-block="info"><div class="lid">${c.imageId || showsIcon(c) ? `<div class="prod">${thumbImg(c)}</div>` : ''}
        <div class="t-footnote" style="color:var(--on-box)">${esc(c.issuer)}</div><div class="t-title1 name">${esc(c.productName)}</div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:8px">${badge}<span class="t-subheadline nw" style="color:var(--on-box)">${esc(formatExpiry(c.expiryDate))}</span></div>${categoryLine(c.category)}</div></div>`,
    amount: c.amount && `<div class="dblock card" data-block="amount"><div class="t-caption1">금액·내용</div><div class="t-headline">${esc(c.amount)}</div></div>`,
    memo: c.memo && `<div class="dblock card" data-block="memo"><div class="t-caption1">메모</div><div class="t-callout" style="white-space:pre-wrap">${esc(c.memo)}</div></div>`,
    original: c.imageId && `<div class="dblock" data-block="original"><button class="btn btn-bordered btn-block" data-action="original" data-id="${esc(c.imageId)}">${ico('image', 'ico--sm')}원본 이미지 보기</button></div>`,
    main: !trashed && `<div class="dblock" data-block="main"><button class="btn btn-filled btn-lg btn-block" data-action="used" data-id="${esc(c.id)}">${ico('check', 'ico--sm')}사용 완료</button></div>`,
    manage: trashed
      ? `<div class="dblock row-gap" data-block="manage"><button class="btn btn-bordered btn-lg" data-action="restore-detail" data-id="${esc(c.id)}">되돌리기</button><button class="btn btn-filled btn-destructive btn-lg" data-action="purge-detail" data-id="${esc(c.id)}">바로 지우기</button></div>`
      : `<div class="dblock row-gap" data-block="manage"><button class="btn btn-bordered" data-action="edit" data-id="${esc(c.id)}">${ico('edit', 'ico--sm')}정보 고치기</button><button class="btn btn-bordered btn-destructive" data-action="delete" data-id="${esc(c.id)}">${ico('trash', 'ico--sm')}휴지통으로</button></div>`,
  };
  const barcode = `<div class="dblock ${box}" data-block="barcode"><div class="body">${barcodeBlock}${c.barcodeValue ? `<span class="code">${esc(groupDigits(c.barcodeValue))}</span>` : ''}
      <div class="foot"><span class="t-footnote">${trashed ? '휴지통에 있는 쿠폰이에요' : '계산할 때 이 화면을 보여 주세요'}</span>${trashed ? '' : `<button class="grip" aria-label="바코드 위치 옮기기. 위아래 화살표 키로도 옮겨요">${GRIP_ICON}</button>`}</div></div></div>`;
  const keys = DETAIL_BLOCKS.filter((k) => blocks[k]);
  const parts = keys.map((k) => blocks[k]);
  parts.splice(barcodeIndex(keys, c.barcodeAfter), 0, barcode);
  return { top: backBar('쿠폰 상세', `<button class="btn btn-icon ${c.isFavorite ? 'is-on' : ''}" data-action="fav" data-id="${esc(c.id)}" aria-pressed="${!!c.isFavorite}" aria-label="즐겨찾기" ${trashed ? 'disabled' : ''}>${ico('star')}</button>`),
    body: `<div class="pad"><div class="dblocks" id="dblocks">${parts.join('')}</div></div>` };
}

/* ---------- 화면: 등록·수정 폼 ---------- */
// 목록에 보일 그림: 상품 사진과 카테고리 아이콘 중 하나
function pictureCard(d) {
  const icon = showsIcon({ ...d, imageId: true });
  const seg = (key, label, on) => `<button class="seg" role="radio" data-action="picture" data-k="${key}" aria-checked="${on}">${label}</button>`;
  return `<div class="card stack"><div class="picrow"><div class="prodpick${icon ? ' is-icon' : ''}">${icon ? categoryIcon(d.category) : d.thumbUrl ? `<img src="${d.thumbUrl}" alt="상품 사진">` : ''}</div>
      <div class="picside"><div class="t-headline" id="pic-lbl">목록에 보일 그림</div><div class="picseg" role="radiogroup" aria-labelledby="pic-lbl">${seg('photo', '사진', !icon)}${seg('icon', '아이콘', icon)}</div></div></div>
    ${d.noProduct && !icon ? '<div class="t-footnote" style="color:var(--ink)">상품 그림을 못 찾았어요. 아이콘을 쓰거나 상품 부분을 직접 골라 주세요.</div>' : ''}
    ${icon ? '' : '<button class="btn btn-bordered btn-block" data-action="crop">상품 부분 고르기</button>'}</div>`;
}
function categoryField(v) {
  const d = v.draft;
  const c = categoryOf(d.category);
  return `<div class="field" id="cat-field"><span class="lbl" id="cat-lbl">카테고리</span><button class="textfield catfield" data-action="category" aria-labelledby="cat-lbl cat-val">${categoryIcon(d.category)}<span id="cat-val"${c ? '' : ' class="is-empty"'}>${c ? c.label : '고르지 않아도 돼요'}</span>${ico('chevron-right', 'ico--sm')}</button>${v.editId || d.catPicked ? '' : '<span class="help">업체명과 상품 이름을 보고 저절로 골라요. 누르면 바꿀 수 있어요.</span>'}</div>`;
}
// 새로 등록하는 쿠폰의 카테고리를 가게와 상품 이름에 맞춘다. 직접 골랐으면(없음 포함) 두고, 이미 등록한 쿠폰은 건드리지 않는다.
// 바뀌었으면 true. 아이콘을 쓰는 중이면 그림이 사라지지 않게 빈 값으로는 바꾸지 않는다
function followShop(v, d) {
  if (v?.editId || d.catPicked) return false;
  const category = autoCategory(d);
  if (category === (d.category || '') || (!category && d.useIcon)) return false;
  d.category = category;
  return true;
}
// 카테고리 고르기. 고른 key, 없음이면 '', 취소하면 undefined
function pickCategory(value) {
  return new Promise((resolve) => {
    $overlay.innerHTML = `<div class="overlay-scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="카테고리 고르기"><div class="grabber"></div><div class="sh-title">카테고리 고르기</div>
      <div class="catgrid" role="radiogroup" aria-label="카테고리">${CATEGORIES.map((c) => `<button class="cat" role="radio" aria-checked="${c.key === value}" data-k="${c.key}">${categoryIcon(c.key)}<span>${c.label.replace('·', '·<wbr>')}</span></button>`).join('')}</div>
      <div class="row-gap mt"><button class="btn btn-bordered" data-c="cancel">취소</button>${categoryOf(value) ? '<button class="btn btn-bordered" data-k="">카테고리 없음</button>' : ''}</div></div></div>`;
    $overlay.onclick = (e) => {
      const b = e.target.closest('[data-k],[data-c]');
      if (!b && e.target.closest('.sheet')) return;
      closeOverlay();
      resolve(b?.dataset.k);
    };
  });
}
// 등록·수정 중에 카테고리나 그림을 바꾼다. 입력하던 글자는 남겨 둔다
async function changePicture(patch) {
  const v = state.view;
  const d = v.draft;
  if (patch.useIcon && !categoryOf(d.category)) patch.category = await pickCategory('');
  if (patch.category !== undefined) d.catPicked = true; // 직접 골랐다. 나중에 끝난 글자 읽기가 바꾸지 않는다
  if (patch.useIcon && !categoryOf(patch.category ?? d.category)) return; // 카테고리를 안 골랐으면 사진 그대로
  if (state.view !== v) return;
  Object.assign(d, readForm());
  Object.assign(d, pictureFields({ ...d, ...patch }));
  render();
}
// 저장을 막을 같은 쿠폰(src/lib/duplicate.js)
function sameCouponOf(v, draft = v.draft, coupons = state.coupons) {
  return findSameCoupon(draft, coupons, v.editId ? coupons.find((x) => x.id === v.editId) : null);
}
const inTrash = (c) => c.status === 'trashed';
// 새로 넣는 중이면 저장 버튼이 건너뛰기로 바뀐다. 고치는 중에는 건너뛸 것이 없어서 저장을 막기만 한다
const sameText = (v, { coupon: c }) => `${inTrash(c) ? '휴지통에' : '이미'} 있는 ${v.editId ? '쿠폰과 번호가 같아서 저장할 수 없어요' : '쿠폰이니 건너뛸게요'}`;
const mainButton = (v, same) => (same && !v.editId ? { action: 'form-skip', label: '건너뛰기' } : { action: 'form-save', label: '저장' });
// 왜 저장할 수 없는지와 어느 쿠폰과 같은지. 쿠폰을 누르면 그 쿠폰으로 가고, 뒤로 누르면 적던 화면으로 돌아온다
function sameHtml(v, same) {
  if (!same) return '';
  const { coupon: c, by } = same;
  const why = by === 'code' ? `바코드 번호가 같아요. ${v.draft.imageBlob ? '번호가 잘못 읽혔으면 아래에서 고쳐 주세요.' : '번호를 다시 확인해 주세요.'}` : `사진이 똑같아요.${codeKey(c.barcodeValue) ? ' 다른 쿠폰이면 아래에 바코드 번호를 적어 주세요.' : ''}`;
  const when = inTrash(c) ? `${formatDay(c.trashedAt)} ${c.trashReason === 'used' ? '사용 완료' : '삭제'}` : formatExpiry(c.expiryDate);
  return `<div class="card stack samecard"><div><div class="t-headline">${inTrash(c) ? '휴지통에' : '이미'} 있는 쿠폰${v.editId ? '이에요' : '이니 건너뛸게요'}</div><div class="t-footnote">${why}${inTrash(c) ? ' 다시 쓰려면 아래 쿠폰을 눌러 되돌려 주세요.' : ''}</div></div>
    <button class="couponbox ${boxClassFor(c)}" data-action="same-open" data-id="${esc(c.id)}"><span class="thumbwrap"><span class="thumb">${thumbImg(c)}</span></span>
      <span class="txt"><span class="brand">${esc(c.issuer)}</span><span class="name">${esc(c.productName)}</span><span class="date">${esc(when)}</span></span>${ico('chevron-right', 'ico--sm')}</button></div>`;
}
// 저장 버튼은 위쪽 줄과 아래 칸에 하나씩 있고, 그때 보이는 쪽만 누를 수 있다
let mainTimer;
const mainButtons = () => [...$app.querySelectorAll('.form-main')];
function setMain(v, same) {
  clearTimeout(mainTimer);
  const { action, label } = mainButton(v, same);
  mainButtons().forEach((b) => { b.classList.remove('is-ok', 'is-no'); b.dataset.action = action; b.textContent = label; });
}
// 저장이 안 됐다: 버튼이 잠깐 빨갛게 바뀌고 이유 글과 함께 흔들린다. 연달아 눌러도 누를 때마다 흔들린다
function showBlocked(v) {
  clearTimeout(mainTimer);
  const buttons = mainButtons();
  const shaking = [...buttons, ...$app.querySelectorAll('.form-err')];
  shaking.forEach((el) => el.classList.remove('is-no'));
  void $app.offsetWidth; // 흔들림을 처음부터 다시 시작하게 한다
  shaking.forEach((el) => el.classList.add('is-no'));
  buttons.forEach((b) => { if (b.dataset.action === 'form-save' && !b.classList.contains('quicksave')) b.textContent = '저장할 수 없어요'; });
  mainTimer = setTimeout(() => {
    $app.querySelectorAll('.form-err').forEach((el) => el.classList.remove('is-no'));
    if (state.view === v) setMain(v, sameCouponOf(v, { ...v.draft, ...readForm() }));
  }, 1200);
}
// 저장됐다: 버튼에 체크와 글을 잠깐 보여 준 뒤 다음 화면으로 간다. 그동안은 다른 것이 눌리지 않게 한다
const SAVED_MS = 500;
async function showSaved(label) {
  clearTimeout(mainTimer);
  mainButtons().forEach((b) => { b.classList.remove('is-no'); b.classList.add('is-ok'); b.innerHTML = `${ico('check', 'ico--sm')}${label}`; });
  $app.inert = true;
  try { await new Promise((done) => { setTimeout(done, SAVED_MS); }); } finally { $app.inert = false; }
}
const sayForm = (text) => $app.querySelectorAll('.form-err').forEach((el) => { el.textContent = text; });
// 적는 동안에는 화면을 다시 그리지 않고 안내만 바꾼다. 안내가 생기거나 없어져도 적던 칸은 제자리에 둔다
function showSame(v, same) {
  const slot = document.getElementById('same-slot');
  if (!slot) return;
  const html = sameHtml(v, same);
  const field = slot.closest('.screen').contains(document.activeElement) ? document.activeElement : null;
  const before = field?.getBoundingClientRect().top;
  sayForm(same ? sameText(v, same) : '');
  setMain(v, same);
  if (slot.dataset.shown !== html) { slot.innerHTML = html; slot.dataset.shown = html; hydrateImages(slot); }
  if (field) slot.closest('.screen').scrollTop += field.getBoundingClientRect().top - before;
}
function formHtml(v) {
  const d = v.draft;
  const same = sameCouponOf(v);
  const { action, label } = mainButton(v, same);
  const idx = v.queue.length > 1 ? `<span class="t-footnote">${v.index + 1} / ${v.queue.length}</span>` : '';
  const field = (id, label, value, extra = '', help = '') => `<div class="field"><span class="lbl">${label}</span><label class="textfield"><input id="f-${id}" value="${esc(value)}" ${extra}></label>${help ? `<span class="help">${help}</span>` : ''}</div>`;
  return { top: `<div class="navbar"><button class="btn btn-plain" data-action="form-cancel">취소</button><span class="nb-title">${v.editId ? '정보 고치기' : '쿠폰 확인'}</span><button class="btn btn-plain quicksave form-main" data-action="${action}">${label}</button></div><div class="form-err t-footnote" role="alert">${same ? esc(sameText(v, same)) : ''}</div>`, // 위의 저장과 오류 글은 글자를 적는 동안에만 보인다
    bottom: `<div class="form-err t-footnote" role="alert">${same ? esc(sameText(v, same)) : ''}</div><button class="btn btn-filled btn-lg btn-block form-main" data-action="${action}">${label}</button>`,
    body: `<div class="pad mt stack">
      ${idx}
      ${ocrNote(d)}
      <div id="same-slot">${sameHtml(v, same)}</div>
      ${d.imageBlob || d.hasImage ? pictureCard(d) : ''}
      ${d.preview ? `<div class="preview-barcode"><img class="barcode-img" src="${d.preview}" alt="인식한 바코드"></div>` : ''}
      ${d.imageBlob && !d.barcodeValue ? `<div class="card" style="background:var(--box-pink)"><div class="t-headline">바코드를 못 찾았어요</div><div class="t-footnote" style="color:var(--ink)">번호를 직접 적어 두면 쿠폰은 저장돼요.</div></div>` : ''}
      ${categoryField(v)}
      ${field('productName', '상품 이름', d.productName, 'placeholder="예: 아메리카노 톨 2잔" autocomplete="off"')}
      ${field('issuer', '업체명', d.issuer, 'placeholder="예: 메가MGC커피" autocomplete="off"')}
      <div class="field"><span class="lbl">유효기간</span><label class="textfield"><input id="f-expiryDate" type="date" value="${esc(d.expiryDate)}"></label><span class="help">캡처에 적힌 날짜를 골라 주세요. 없으면 비워 둬요.</span></div>
      ${field('amount', '금액·내용', d.amount, 'placeholder="예: 5,000원" autocomplete="off"')}
      ${field('barcodeValue', '바코드 번호', d.barcodeValue, 'inputmode="numeric" autocomplete="off"')}
      <div class="field"><span class="lbl">메모</span><div class="texteditor"><textarea id="f-memo" placeholder="사용처나 메모를 적어 두세요">${esc(d.memo)}</textarea></div></div>
    </div>` };
}

/* ---------- 렌더 ---------- */
// 돌아갈 곳이 있는 화면은 { top, body, bottom }을 돌려준다. top(위쪽 줄)과 bottom(저장 버튼)은 .screen 밖에 그려서 스크롤해도 제자리에 있다
function backBar(title, right = '') {
  return `<div class="navbar"><button class="btn btn-icon" data-action="back" aria-label="뒤로">${ico('back')}</button><span class="nb-title">${title}</span>${right}</div>`;
}
function tabbarHtml() {
  const trashN = state.coupons.filter((c) => c.status === 'trashed').length;
  const tab = (id, icon, label, badge = 0, add = false) => `<button class="tab" ${state.tab === id && !add ? 'aria-current="page"' : ''} data-action="${add ? 'add' : 'tab'}" data-tab="${id}" ${add ? 'aria-label="쿠폰 추가"' : ''}><span class="pip">${ico(icon)}${badge ? `<span class="badge">${badge}</span>` : ''}</span>${label}</button>`;
  return `<nav class="tabbar" aria-label="메뉴">${tab('home', 'home', '홈')}${tab('add', 'ticket-plus', '추가', 0, true)}${tab('trash', 'trash', '휴지통', trashN)}${tab('settings', 'settings', '설정')}</nav>`;
}
function centerScreen(inner) {
  $app.innerHTML = `<div class="center-screen">${inner}</div>`;
}
// 페이지가 아니라 .screen 칸이 스크롤된다(src/lib/appShell.js)
function scrollTop() { const el = $app.querySelector(':scope > .screen'); if (el) el.scrollTop = 0; }
const screenHud = createScreenHud();
const showScreenHud = () => screenHud.show(state.gate === 'app' && state.admin === true && state.settings.screenHud === true);
let renderSeq = 0;
let composing = false; let renderAfterCompose = false;
let trashScroll = null; // 휴지통 목록에서 상세로 들어갈 때 보던 자리
let sorting = false; // 홈 영역이나 상세의 바코드를 끄는 중
// 새 버전 알림 줄. 하단 메뉴가 있는 화면에만 나와서, 등록·수정하던 글자를 새로고침으로 잃지 않는다
function updateBarHtml() {
  if (!state.update) return '';
  return `<div class="update-bar" role="status"><span>새 버전(v${esc(state.update)})이 나왔어요</span><button class="btn btn-sm btn-filled" data-action="update">업데이트</button></div>`;
}
async function render() {
  if (sorting) return; // 끄는 동안은 화면을 갈아끼우지 않는다. 놓으면 다시 그린다
  if (composing) { renderAfterCompose = true; return; } // 한글을 조합하는 동안은 화면을 갈아끼우지 않는다
  const seq = ++renderSeq;
  if (state.view?.type === 'admin' && !state.admin) state.view = null;
  showScreenHud();
  if (!usageOpen()) usagePanel.unmount(); // 떠나면 서버를 더 읽지 않는다
  if (state.gate === 'loading') return centerScreen('<div class="spinner" role="status" aria-label="불러오는 중"></div>');
  if (state.gate === 'login') {
    return centerScreen(`<img class="logo" src="./icons/icon-192.png" alt="">
      <div class="t-largeTitle">나나쿠폰</div><div class="t-body">가족 쿠폰함이에요.<br>앱을 지웠거나 폰을 바꿨어도, 같은 구글 계정으로 로그인하면 쿠폰이 돌아와요.</div>
      <button class="btn btn-prominent btn-lg" data-action="login">구글로 로그인하고 내 쿠폰 불러오기</button>
      ${state.loginError ? `<div class="t-footnote" style="color:var(--urgent-ink)">${esc(state.loginError)}</div>` : ''}`);
  }
  if (state.gate === 'denied') {
    return centerScreen(`<div class="t-title1">사용할 수 없는 계정이에요</div><div class="t-body">${esc(state.user?.email || '')}<br>허용된 가족 계정이 아니에요. 다른 계정으로 로그인해 주세요.</div>
      <button class="btn btn-filled btn-lg" data-action="logout">로그아웃</button>`);
  }
  const v = state.view;
  let html = '';
  let tabbar = true;
  if (v?.type === 'form') { html = formHtml(v); tabbar = false; }
  else if (v?.type === 'detail') { html = await detailHtml(v.id); tabbar = false; }
  else if (v?.type === 'notes') { html = notesHtml(); tabbar = false; }
  else if (v?.type === 'account' && state.user) { html = accountHtml(); tabbar = false; }
  else if (v?.type === 'storage') { html = storageHtml(); tabbar = false; }
  else if (v?.type === 'admin') html = adminHtml();
  else if (state.tab === 'trash') html = trashHtml();
  else if (state.tab === 'settings') html = settingsHtml();
  else html = homeHtml();
  if (seq !== renderSeq) return; // 더 최근 렌더가 있으면 버린다
  const { top = '', body, bottom = '' } = typeof html === 'string' ? { body: html } : html;
  const q = document.getElementById('q');
  const hadFocus = q && document.activeElement === q;
  const caret = hadFocus ? q.selectionStart : 0;
  // 스크롤되는 칸은 그대로 두고 내용만 바꿔서, 다시 그려도 보던 자리와 스크롤이 끊기지 않는다
  let screen = $app.querySelector(':scope > .screen');
  if (!screen) { $app.innerHTML = '<main class="screen"></main>'; screen = $app.firstElementChild; }
  const keepScroll = screen.scrollTop;
  $app.querySelectorAll(':scope > :not(.screen)').forEach((el) => el.remove());
  screen.className = `screen ${top ? 'has-topbar' : ''} ${tabbar ? 'has-tabbar' : ''} ${tabbar && state.update ? 'has-update' : ''}`;
  screen.innerHTML = body;
  if (top) screen.insertAdjacentHTML('beforebegin', `<header class="topbar">${top}</header>`);
  if (bottom) screen.insertAdjacentHTML('afterend', `<div class="savebar">${bottom}</div>`);
  if (usageOpen()) usagePanel.mount(document.getElementById('usage-panel'));
  if (tabbar) screen.insertAdjacentHTML('afterend', `<div class="tabbar-wrap">${updateBarHtml()}${tabbarHtml()}</div>`);
  if (hadFocus) { const n = document.getElementById('q'); n?.focus(); n?.setSelectionRange(caret, caret); }
  screen.scrollTop = keepScroll;
  if (!v && state.tab === 'trash' && trashScroll !== null) { screen.scrollTop = trashScroll; trashScroll = null; }
  showScreenHud();
  hydrateImages($app);
  hydrateBarcode();
  manageWakeLock(v?.type === 'detail');
}
// 저장소에서 꺼낸 원본이 읽히는지 확인하고, 못 읽으면 서버에서 다시 받아 채운다(iOS가 저장소 파일을 잃는 경우 대비)
async function readOriginal(imageId) {
  const row = await db.images.get(imageId);
  if (!row) return null;
  try {
    const buf = await row.blob.arrayBuffer();
    if (!buf.byteLength) throw new Error('empty');
    return new Blob([buf], { type: row.blob.type || row.mimeType || 'image/jpeg' });
  } catch {
    const c = state.coupons.find((x) => x.imageId === imageId);
    if (!state.user || !c) return null;
    try {
      const blob = await fetchPhoto(state.user.uid, 'images', imageId, { type: row.mimeType || c.imageMime || 'image/jpeg' });
      await db.images.update(imageId, { blob });
      toast('원본 이미지를 서버에서 다시 받았어요');
      return blob;
    } catch { return null; }
  }
}

// 바코드 그림은 한 번 만들면 계속 쓴다(화면이 다시 그려져도 깜빡이거나 깨지지 않게)
const barcodeCache = new Map();
const barcodeKey = (c) => `${c.imageId}:${c.displayMode || 'crop'}:${JSON.stringify(c.barcodeRegion || null)}`;
function rememberBarcode(key, url) {
  barcodeCache.set(key, url);
  while (barcodeCache.size > 6) { // 오래된 것부터 버린다
    const [k, u] = barcodeCache.entries().next().value;
    barcodeCache.delete(k); URL.revokeObjectURL(u);
  }
}
// v0.6까지 있던 "바코드 위치 조정"으로 칸을 바꾼 쿠폰(displayMode가 있는 쿠폰)은 원본에서 다시 읽어 처음 인식한 자리로 되돌린다.
// 다시 읽은 값이 저장된 번호와 다르면 건드리지 않고, 조정해 둔 모양 그대로 보여 준다.
const undoTried = new Set();
async function undoOldAdjust(c, src) {
  if (!c.displayMode || undoTried.has(c.id)) return false;
  undoTried.add(c.id);
  try {
    const bmp = await decode(src);
    const { imageData, scale } = toImageData(bmp);
    bmp.close?.();
    await initBarcode(zxingWasmUrl);
    const found = await detectBarcode(imageData);
    if (!found || found.value !== c.barcodeValue) return false;
    const { x, y, w, h } = found.region;
    await updateCoupon(c.id, { barcodeRegion: { x: x / scale, y: y / scale, w: w / scale, h: h / scale }, displayMode: '' });
    return true;
  } catch (e) { console.warn('undo adjust failed', e); return false; }
}
async function hydrateBarcode() {
  const img = $app.querySelector('img[data-barcode]');
  if (!img) return;
  const c = state.view?.type === 'detail' ? state.coupons.find((x) => x.id === state.view.id) : null;
  if (!c) return;
  const key = barcodeKey(c);
  const hit = barcodeCache.get(key);
  if (hit) { if (img.getAttribute('src') !== hit) img.src = hit; return; }
  const row = await db.images.get(img.dataset.barcode);
  if (!row) {
    // 쿠폰은 받았지만 이미지를 아직 못 받았을 때: 번호만 보여 주고 다음 동기화 때 다시 받는다
    img.replaceWith(Object.assign(document.createElement('div'), { className: 't-footnote', textContent: '바코드 이미지를 아직 못 받았어요. 번호로 쓸 수 있고, 동기화되면 이미지가 보여요.' }));
    return;
  }
  const src = await readOriginal(c.imageId);
  if (!src) { img.replaceWith(Object.assign(document.createElement('div'), { className: 't-footnote', textContent: '바코드 이미지를 읽지 못했어요. 번호로 쓸 수 있어요. 설정에서 동기화하면 다시 받아요.' })); return; }
  if (await undoOldAdjust(c, src)) { await afterChange(); return; }
  const blob = c.displayMode === 'full' ? src : (await cropBarcode(src, c.barcodeRegion).catch(() => null)) || src;
  if (barcodeCache.has(key)) { if (img.getAttribute('src') !== barcodeCache.get(key)) img.src = barcodeCache.get(key); return; } // 그 사이 다른 렌더가 만들었다
  rememberBarcode(key, URL.createObjectURL(blob));
  img.src = barcodeCache.get(key);
}

/* ---------- 화면 꺼짐 방지 ---------- */
let wakeLock = null;
async function manageWakeLock(want) {
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* 지원하지 않거나 거부됨: 무시 */ }
}

/* ---------- 쿠폰 추가 ---------- */
function openAddSheet() {
  $overlay.innerHTML = `<div class="overlay-scrim" data-action="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grabber"></div><div class="sh-title">쿠폰 추가</div>
    ${(window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) ? '' : `<div class="card" style="background:var(--box-lemon);margin-bottom:12px"><div class="t-headline">브라우저 탭에서 열었어요</div><div class="t-footnote" style="color:var(--ink)">지금 등록한 쿠폰은 홈 화면 앱에서 안 보일 수 있어요. Safari 공유 버튼의 "홈 화면에 추가"로 만든 아이콘에서 등록해 주세요.</div></div>`}
    <div class="stack"><button class="btn btn-filled btn-block" data-action="pick">${ico('image', 'ico--sm')}사진에서 고르기</button>
    <button class="btn btn-bordered btn-block" data-action="manual">${ico('edit', 'ico--sm')}직접 입력하기</button></div>
    <input id="file" type="file" accept="image/*" multiple class="hidden"></div></div>`;
  const input = document.getElementById('file');
  input.addEventListener('change', () => { if (input.files?.length) processFiles([...input.files]); });
}
function showBusy(text) {
  $overlay.innerHTML = `<div class="overlay-scrim center"><div class="alert"><div class="al-body"><div class="spinner" style="margin:0 auto 12px" role="status"></div><div class="al-title">${esc(text)}</div></div></div></div>`;
}
async function processFiles(files) {
  const drafts = [];
  const skipped = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    showBusy(`읽는 중… ${i + 1} / ${files.length}`);
    try {
      let file = f;
      if (f.size > MAX_BYTES) {
        showBusy(`큰 이미지를 줄이는 중… ${i + 1} / ${files.length}`);
        await initBarcode(zxingWasmUrl);
        const r = await shrinkImage(f, (img) => detectBarcode(img));
        if (r.how === 'resized' && !r.verified) {
          closeOverlay();
          const keep = await confirmDialog({ title: '줄이면 바코드가 흐려져요', message: `${f.name || '이 이미지'}는 20MB가 넘는데, 줄이면 바코드가 같은 값으로 읽히지 않아요. 크지만 원본 그대로 등록할까요?`, ok: '원본 그대로', destructive: false });
          if (!keep) { skipped.push(`${f.name || '이미지'}: 등록하지 않았어요`); continue; }
          showBusy(`읽는 중… ${i + 1} / ${files.length}`);
        } else {
          file = new File([r.blob], (f.name || 'coupon').replace(/\.[^.]+$/, '') + (r.how === 'lossless' ? '.png' : '.jpg'), { type: r.blob.type });
        }
      }
      drafts.push(await buildDraft(file));
    } catch (e) {
      console.warn('draft failed', e);
      skipped.push(`${f.name || '이미지'}: 읽지 못했어요`);
    }
  }
  closeOverlay();
  if (skipped.length) toast(skipped[0] + (skipped.length > 1 ? ` 외 ${skipped.length - 1}장` : ''));
  if (!drafts.length) return;
  drafts.forEach((d) => { if (d.imageBlob) d.ocr = 'running'; });
  state.view = { type: 'form', queue: drafts, index: 0, draft: drafts[0] };
  render();
  scrollTop();
  runOcr(drafts);
}
// 사진 글자를 읽어 비어 있는 칸만 채운다. 사용자가 이미 적은 값은 건드리지 않는다.
let ocrStatus = null; // 지금 읽는 단계(ocr.js의 onStatus)
function showOcrStatus(s) {
  ocrStatus = s;
  // 글자를 적는 중일 수 있어서 화면을 다시 그리지 않고 안내 글만 바꾼다
  const el = document.getElementById('ocr-running');
  if (el) el.textContent = ocrRunningText(s);
}
async function runOcr(drafts) {
  for (const d of drafts) {
    if (!d.imageBlob) continue;
    try {
      const text = await recognizeText(d.imageBlob, { onStatus: showOcrStatus });
      const r = parseCoupon(text);
      if (state.view?.draft === d) Object.assign(d, readForm()); // 입력하던 글자를 먼저 챙긴다
      d.ocrFilled = [];
      for (const k of ['productName', 'issuer', 'expiryDate', 'amount']) {
        if (r[k] && !d[k]) { d[k] = r[k]; d.ocrFilled.push(k); }
      }
      d.seen = { category: r.category, issuer: r.issuer, productName: r.productName };
      if (followShop(null, d) && d.category) d.ocrFilled.push('category');
      d.ocr = 'done';
    } catch (e) {
      console.warn('ocr failed', e);
      if (state.view?.draft === d) Object.assign(d, readForm()); // 못 읽었을 때도 그동안 적은 글자는 남긴다
      d.ocr = 'failed';
      d.ocrWhy = e?.code === 'download' || ocrStatus?.step === 'download' ? 'download' : '';
    }
    if (state.view?.type === 'form' && state.view.draft === d) render();
  }
}
function ocrNote(d) {
  if (d.ocr === 'running') return `<div class="card ocrnote"><div class="spinner" style="flex:none;width:20px;height:20px;border-width:3px" role="status"></div><div class="t-footnote" id="ocr-running" style="color:var(--ink)">${ocrRunningText(ocrStatus)}</div></div>`;
  if (d.ocr === 'done') return d.ocrFilled?.length ? `<div class="card ocrnote" style="background:var(--box-mint)"><div class="t-footnote" style="color:var(--ink)">사진에서 읽어 넣었어요. 틀린 곳이 없는지 확인해 주세요.</div></div>` : `<div class="card ocrnote"><div class="t-footnote" style="color:var(--ink)">사진에서 읽은 글자로는 채울 칸을 못 찾았어요. 직접 적어 주세요.</div></div>`;
  if (d.ocr === 'failed') return `<div class="card ocrnote"><div class="t-footnote" style="color:var(--ink)">${ocrFailedText(d.ocrWhy)}</div></div>`;
  return '';
}
async function buildDraft(file) {
  const bmp = await decode(file);
  const { imageData, scale } = toImageData(bmp);
  let found = null;
  try {
    await initBarcode(zxingWasmUrl);
    found = await detectBarcode(imageData);
  } catch (e) {
    console.warn('barcode failed', e);
  }
  const region = found ? { x: found.region.x / scale, y: found.region.y / scale, w: found.region.w / scale, h: found.region.h / scale } : null;
  const { found: hasProduct, region: thumbRegion } = suggestProductRegion(imageData, found ? found.region : null);
  const sc = 1 / scale;
  const thumbRegionFull = { x: thumbRegion.x * sc, y: thumbRegion.y * sc, w: thumbRegion.w * sc, h: thumbRegion.h * sc };
  const thumb = await cropSquare(bmp, thumbRegionFull);
  const sha = await sha256Hex(file);
  const samePhotoIds = await findSamePhoto(sha, file.size);
  const crop = region ? await cropBarcode(file, region).catch(() => null) : null;
  const draft = {
    imageBlob: file, thumb, thumbRegion: thumbRegionFull, noProduct: !hasProduct, thumbUrl: URL.createObjectURL(thumb), sha256: sha, width: bmp.width, height: bmp.height, samePhotoIds,
    productName: '', issuer: '', expiryDate: parseLooseDate(file.name), amount: '', memo: '',
    barcodeValue: found?.value || '', barcodeType: found?.type || '', barcodeRegion: region,
    preview: crop ? URL.createObjectURL(crop) : '',
  };
  bmp.close?.();
  return draft;
}
function manualDraft() {
  return { imageBlob: null, productName: '', issuer: '', expiryDate: '', amount: '', memo: '', barcodeValue: '', barcodeType: '', barcodeRegion: null, preview: '' };
}
function readForm() {
  const g = (id) => document.getElementById(`f-${id}`)?.value ?? '';
  return { productName: g('productName'), issuer: g('issuer'), expiryDate: g('expiryDate'), amount: g('amount'), barcodeValue: g('barcodeValue').replace(/\s+/g, ''), memo: g('memo') };
}
let saving = false; // 저장하는 동안 또 눌러도 두 번 등록하지 않는다
async function saveForm() {
  if (saving) return;
  saving = true;
  try { await saveDraft(); } finally { saving = false; }
}
async function saveDraft() {
  const v = state.view;
  const f = readForm();
  const say = (text) => { sayForm(text); if (text) showBlocked(v); }; // 먼저 비우지 않는다. 비웠다가 같은 글을 다시 쓰면 아래 칸이 줄었다 늘어 깜빡인다
  if (f.expiryDate && !isValidDateStr(f.expiryDate)) { say('날짜를 다시 확인해 주세요'); return; }
  if (!f.productName.trim() && !f.barcodeValue && !v.draft.imageBlob) { say('이름이나 바코드 번호를 적어 주세요'); return; }
  try {
    if (!v.editId && v.draft.sha256) v.draft.samePhotoIds = await findSamePhoto(v.draft.sha256, v.draft.imageBlob.size);
    const same = sameCouponOf(v, { ...v.draft, ...f }, await listCoupons());
    if (state.view !== v) return;
    if (same) {
      showSame(v, same);
      showBlocked(v);
      // 적는 중이면 위쪽 줄 아래에 이유가 나온다. 아니면 맨 위 안내를 보여 준다
      if (!document.documentElement.classList.contains('typing')) scrollTop();
      return;
    }
    say('');
    document.activeElement?.blur(); // 적던 칸이 사라지기 전에 키보드를 내린다
    if (v.editId) {
      const cur = state.coupons.find((x) => x.id === v.editId);
      const patch = {
        ...pictureFields(v.draft),
        productName: f.productName.trim() || '이름 없는 쿠폰', issuer: f.issuer.trim(), expiryDate: f.expiryDate,
        amount: f.amount.trim(), barcodeValue: f.barcodeValue, memo: f.memo.trim(),
      };
      if (v.draft.newThumb && cur?.imageId) {
        // 상품 이미지를 다시 골랐다: 이 폰의 썸네일을 바꾸고, 다른 기기가 알 수 있게 번호를 올린다
        const rev = (cur.thumbRev || 0) + 1;
        await db.images.update(cur.imageId, { thumb: v.draft.newThumb, thumbRev: rev, sent: 0, stored: 0 });
        patch.thumbRegion = v.draft.thumbRegion;
        patch.thumbRev = rev;
        const old = urlCache.get(`t:${cur.imageId}`);
        if (old) urlCache.delete(`t:${cur.imageId}`); // 화면에 남은 그림이 깨지지 않게 주소는 바로 지우지 않는다
      }
      await updateCoupon(v.editId, patch);
      await showSaved('고쳤어요');
      state.view = { type: 'detail', id: v.editId, back: v.back };
    } else {
      const d = v.draft;
      const image = d.imageBlob ? { blob: d.imageBlob, thumb: d.thumb, mimeType: d.imageBlob.type, sizeBytes: d.imageBlob.size, width: d.width, height: d.height, sha256: d.sha256 } : null;
      await createCoupon({ fields: { ...f, category: d.category, useIcon: d.useIcon, barcodeType: d.barcodeType, barcodeRegion: d.barcodeRegion, thumbRegion: d.thumbRegion || null }, image });
      await showSaved('저장했어요');
      const more = await nextInQueue(v);
      if (more) { await afterChange(); scrollTop(); return; }
    }
    await afterChange();
  } catch (e) {
    console.error(e);
    say(e?.name === 'QuotaExceededError' ? '저장 공간이 부족해요' : '저장하지 못했어요. 다시 해 주세요');
  }
}

// 이미 있는 쿠폰은 저장하지 않고 넘어간다
async function skipDraft() {
  if (saving) return;
  saving = true;
  try {
    document.activeElement?.blur();
    await nextInQueue(state.view);
    toast('건너뛰었어요');
    render();
    scrollTop();
  } finally { saving = false; }
}
// 여러 장을 고른 중이면 다음 장으로, 마지막이면 홈으로. 다음 장이 있으면 true
async function nextInQueue(v) {
  const draft = v.queue[v.index + 1];
  if (!draft) { state.view = null; state.tab = 'home'; return false; }
  // 방금 저장한 사진과 똑같은 사진일 수 있어서 다시 본다
  if (draft.sha256) draft.samePhotoIds = await findSamePhoto(draft.sha256, draft.imageBlob.size);
  state.view = { ...v, index: v.index + 1, draft };
  return true;
}

/* ---------- 상품 이미지 고르기 ---------- */
async function openCropFor(v) {
  const d = v.draft;
  let blob = d.imageBlob;
  const saved = v.editId ? state.coupons.find((x) => x.id === v.editId) : null;
  if (!blob && saved) blob = (await db.images.get(saved.imageId))?.blob;
  if (!blob) { toast('원본 이미지가 없어요'); return; }
  const keep = readForm(); // 입력하던 글자는 남겨 둔다
  Object.assign(d, keep);
  const region = await pickSquare(blob, d.thumbRegion, d.barcodeRegion || saved?.barcodeRegion);
  if (!region) return;
  const thumb = await cropSquare(blob, region);
  d.thumbRegion = region;
  d.noProduct = false;
  d.thumbUrl = URL.createObjectURL(thumb);
  if (v.editId) d.newThumb = thumb; else d.thumb = thumb;
  render();
}

// 캡처 위에 정사각형 칸을 얹는다. 그림을 톡 누르면 그 그림에 맞추고, 끌어서 옮기거나 크기를 바꿀 수도 있다. 취소하면 null.
const CROP_HINT = '상품을 톡 누르면 칸을 맞춰요. 칸을 끌면 옮겨지고, 모서리 점을 끌거나 두 손가락으로 벌리면 커져요';
const TAP_MOVE = 8; const TAP_MS = 500; // 이보다 많이 움직이거나 오래 누르면 톡 누른 게 아니다
function pickSquare(blob, initial, barcodeRegion = null) {
  return new Promise(async (resolve) => {
    const bmp = await createImageBitmap(blob);
    const W = bmp.width;
    const H = bmp.height;
    const url = URL.createObjectURL(blob);
    const maxSide = Math.min(W, H);
    let side = Math.min(maxSide, Math.max(40, initial?.w || maxSide * 0.5));
    let x = Math.min(Math.max(0, initial?.x ?? (W - side) / 2), W - side);
    let y = Math.min(Math.max(0, initial?.y ?? 0), H - side);
    $overlay.innerHTML = `<div class="viewer cropper"><div class="vbar" style="justify-content:space-between"><button class="btn btn-plain" style="color:#fff" data-c="cancel">취소</button><span class="t-headline" style="color:#fff;align-self:center">상품 부분 고르기</span><button class="btn btn-plain" style="color:#fff" data-c="ok">적용</button></div>
      <div class="cropstage"><div class="cropwrap"><img src="${url}" alt="쿠폰 원본" draggable="false"><div class="cropbox" aria-label="상품 이미지 영역"><i class="chd" data-h="nw"></i><i class="chd" data-h="ne"></i><i class="chd" data-h="sw"></i><i class="chd" data-h="se"></i></div></div></div>
      <div class="cropctl"><span role="status" style="color:#fff;font:400 var(--fs-sub) var(--font-body)">${CROP_HINT}</span></div></div>`;
    document.activeElement?.blur?.(); // 입력하다 눌렀으면 키보드를 닫는다. 열려 있으면 화면이 밀린 채 뜬다
    const wrap = $overlay.querySelector('.cropwrap');
    const box = $overlay.querySelector('.cropbox');
    const draw = () => {
      box.style.left = `${(x / W) * 100}%`; box.style.top = `${(y / H) * 100}%`;
      box.style.width = `${(side / W) * 100}%`; box.style.height = `${(side / H) * 100}%`;
    };
    draw();
    const clampBox = () => { side = Math.min(Math.max(20, side), maxSide); x = Math.min(Math.max(0, x), W - side); y = Math.min(Math.max(0, y), H - side); };
    // 한 손가락: 칸 안쪽을 끌면 이동, 모서리 점을 끌면 크기. 두 손가락: 벌리고 오므려 크기.
    const ptrs = new Map();
    let mode = null; let st = null;
    let tap = null; // 톡 누른 건지 보는 중: 누른 자리와 시각, 그때의 칸
    let parts = null; // 그림 덩어리들. 처음 누를 때 한 번만 찾는다
    const hint = $overlay.querySelector('.cropctl span');
    const fitTo = (px, py) => {
      if (!parts) {
        const { imageData, scale: s } = toImageData(bmp);
        const b = barcodeRegion;
        parts = findParts(imageData, b && { x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s })
          .map((p) => ({ ...p, x: p.x / s, y: p.y / s, w: p.w / s, h: p.h / s }));
      }
      const part = partAt(parts, px, py, W * 0.04);
      hint.textContent = part ? CROP_HINT : '여기서는 그림을 못 찾았어요. 칸을 끌어서 맞춰 주세요';
      if (!part) return;
      const r = squareAround(part, W, H);
      side = r.w; x = r.x; y = r.y; clampBox(); draw();
    };
    const toImg = (e) => { const r = wrap.getBoundingClientRect(); return { px: ((e.clientX - r.left) / r.width) * W, py: ((e.clientY - r.top) / r.height) * H, k: W / r.width }; };
    const startPinch = () => {
      const [p1, p2] = [...ptrs.values()];
      st = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1, side, cx: x + side / 2, cy: y + side / 2 };
      mode = 'pinch';
    };
    wrap.addEventListener('pointerdown', (e) => {
      if (ptrs.size >= 2) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { wrap.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
      if (ptrs.size === 2) { tap = null; startPinch(); return; }
      const h = e.target.closest?.('[data-h]');
      const { px, py } = toImg(e);
      tap = h ? null : { cx: e.clientX, cy: e.clientY, at: e.timeStamp, x, y };
      if (h) {
        const hx = h.dataset.h.includes('w'); const hy = h.dataset.h.includes('n');
        mode = 'resize'; st = { ax: hx ? x + side : x, ay: hy ? y + side : y, hx, hy };
      } else if (px >= x && px <= x + side && py >= y && py <= y + side) {
        mode = 'move'; st = { px, py, x, y };
      } else { mode = null; }
    });
    wrap.addEventListener('pointermove', (e) => {
      const cur = ptrs.get(e.pointerId);
      if (!cur) return;
      cur.x = e.clientX; cur.y = e.clientY;
      if (tap && Math.hypot(e.clientX - tap.cx, e.clientY - tap.cy) > TAP_MOVE) tap = null;
      if (mode === 'pinch' && ptrs.size === 2) {
        const [p1, p2] = [...ptrs.values()];
        const ratio = (Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1) / st.d;
        side = st.side * ratio; clampBox();
        x = st.cx - side / 2; y = st.cy - side / 2; clampBox();
      } else if (mode === 'move') {
        const { px, py } = toImg(e);
        x = st.x + (px - st.px); y = st.y + (py - st.py); clampBox();
      } else if (mode === 'resize') {
        const { px, py } = toImg(e);
        const roomX = st.hx ? st.ax : W - st.ax; const roomY = st.hy ? st.ay : H - st.ay;
        const want = Math.max(Math.abs(px - st.ax), Math.abs(py - st.ay));
        side = Math.min(Math.max(20, want), roomX, roomY, maxSide);
        x = st.hx ? st.ax - side : st.ax; y = st.hy ? st.ay - side : st.ay;
      } else return;
      draw();
    });
    const end = (e) => {
      if (!ptrs.delete(e.pointerId)) return;
      if (tap && e.type === 'pointerup' && e.timeStamp - tap.at < TAP_MS) {
        x = tap.x; y = tap.y; draw(); // 누르는 동안 살짝 밀린 칸은 되돌린다
        const { px, py } = toImg(e);
        fitTo(px, py);
      }
      tap = null;
      if (ptrs.size === 1 && mode === 'pinch') { mode = null; } // 한 손가락만 남으면 다음 터치까지 쉼
      if (ptrs.size === 0) mode = null;
    };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
    $overlay.onclick = (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      URL.revokeObjectURL(url);
      bmp.close?.();
      closeOverlay();
      resolve(b.dataset.c === 'ok' ? { x, y, w: side, h: side } : null);
    };
  });
}

/* ---------- 홈 영역 순서 ---------- */
const sectionEl = (key) => document.querySelector(`#hsecs > [data-sec="${key}"]`);
async function moveHomeSection(key, to) {
  const visible = [...document.querySelectorAll('#hsecs > .hsec')].map((el) => el.dataset.sec);
  state.settings.homeOrder = moveSection(state.settings.homeOrder, visible, key, to);
  state.showAll = false;
  render();
  await setSetting('homeOrder', state.settings.homeOrder);
}
attachSectionDrag({
  onStart: () => { sorting = true; },
  onDrop: async (key, to, from) => {
    sorting = false;
    if (to === from) render();
    else await moveHomeSection(key, to);
    sectionEl(key)?.scrollIntoView({ block: 'nearest' });
  },
});
document.addEventListener('keydown', async (e) => {
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  const el = step && e.target.closest?.('.grip')?.closest('.hsec');
  if (!el || sorting) return;
  e.preventDefault();
  const at = [...el.parentElement.children].indexOf(el);
  await moveHomeSection(el.dataset.sec, Math.max(0, at + step));
  sectionEl(el.dataset.sec)?.querySelector('.grip')?.focus();
});

/* ---------- 상세의 바코드 위치 ---------- */
// 쿠폰마다 따로 저장한다. 쿠폰 정보에 들어가서 동기화와 복원도 같이 된다.
async function moveBarcode(index) {
  const root = document.getElementById('dblocks');
  const c = state.view?.type === 'detail' && state.coupons.find((x) => x.id === state.view.id);
  if (!root || !c) { render(); return; }
  const others = [...root.children].map((el) => el.dataset.block).filter((k) => k !== 'barcode');
  c.barcodeAfter = afterFor(others, index); // 저장을 기다리는 동안 옛 자리가 비치지 않게 화면부터 바꾼다
  await render();
  document.querySelector('#dblocks > [data-block="barcode"]')?.scrollIntoView({ block: 'nearest' });
  try {
    await updateCoupon(c.id, { barcodeAfter: c.barcodeAfter });
  } catch (e) {
    console.warn('barcode move failed', e);
    toast('바코드 위치를 저장하지 못했어요');
    await reload(); render(); return;
  }
  await reload();
  scheduleSync();
}
attachBarcodeDrag({
  onStart: () => { sorting = true; },
  onDrop: (to, from) => {
    sorting = false;
    if (to === from) render();
    else moveBarcode(to);
  },
});
document.addEventListener('keydown', async (e) => {
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  const el = step && e.target.closest?.('.dblock .grip')?.closest('.dblock');
  if (!el || sorting) return;
  e.preventDefault();
  await moveBarcode([...el.parentElement.children].indexOf(el) + step);
  document.querySelector('.dblock .grip')?.focus({ preventScroll: true });
});

/* ---------- 이벤트 ---------- */
// 검색: 입력칸은 그대로 두고 아래 목록만 바꾼다(입력칸을 새로 그리면 iOS 한글 조합이 끊겨 자모가 따로 찍혀요)
function applyQuery(value) {
  state.query = value;
  const body = document.getElementById('homebody');
  if (!body) { render(); return; }
  body.innerHTML = homeBodyHtml();
  document.getElementById('q-clear')?.classList.toggle('hidden', !value);
  hydrateImages(body);
}
document.addEventListener('compositionstart', (e) => { if (e.target.id === 'q') composing = true; });
document.addEventListener('focusout', (e) => { if (e.target.id === 'q' && composing) { composing = false; if (renderAfterCompose) { renderAfterCompose = false; render(); } } });
document.addEventListener('compositionend', (e) => {
  if (e.target.id !== 'q') return;
  composing = false;
  applyQuery(e.target.value);
  if (renderAfterCompose) { renderAfterCompose = false; render(); }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') applyQuery(e.target.value);
  if (e.target.id === 'rule-q') filterRules(e.target.value);
  // 가게나 상품 이름을 적으면 카테고리가 따라간다. 적던 칸은 그대로 두고 카테고리 칸만 바꾼다
  if (e.target.id === 'f-issuer' || e.target.id === 'f-productName') {
    const v = state.view;
    if (v?.type !== 'form' || v.editId) return;
    Object.assign(v.draft, readForm());
    if (!followShop(v, v.draft)) return;
    document.getElementById('cat-field').outerHTML = categoryField(v);
    const pic = document.querySelector('.prodpick.is-icon');
    if (pic) pic.innerHTML = categoryIcon(v.draft.category);
  }
  // 번호를 적으면 같은 쿠폰이 있는지 바로 알려 준다
  if (e.target.id === 'f-barcodeValue' && state.view?.type === 'form') {
    const v = state.view;
    showSame(v, sameCouponOf(v, { ...v.draft, ...readForm() }));
  }
});
// 상세를 떠난다. 등록하다가 같은 쿠폰을 보러 온 것이면 적던 화면으로 돌아간다.
// 되돌린 쿠폰이 등록하려던 것이면(한 장) 더 등록할 것이 없어서 홈으로 간다
function leaveDetail(restored = false) {
  const back = state.view?.back;
  const done = restored && back && !back.editId && back.queue.length === 1;
  if (done) state.tab = 'home';
  state.view = done ? null : back || null;
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  if (a === 'scrim') { if (e.target === el) closeOverlay(); return; }
  switch (a) {
    case 'tab': trashScroll = null; state.tab = el.dataset.tab; state.view = null; render(); scrollTop(); break;
    case 'add': openAddSheet(); break;
    case 'pick': document.getElementById('file').click(); break;
    case 'manual': closeOverlay(); state.view = { type: 'form', queue: [manualDraft()], index: 0, draft: manualDraft() }; render(); scrollTop(); break;
    case 'open':
      // 휴지통에서 들어가면 보던 자리를 적어 두었다가 돌아올 때 되돌린다
      if (state.tab === 'trash' && !state.view) trashScroll = $app.querySelector(':scope > .screen')?.scrollTop || 0;
      state.view = { type: 'detail', id }; render(); scrollTop(); break;
    case 'back': leaveDetail(); render(); break;
    case 'same-open': Object.assign(state.view.draft, readForm()); state.view = { type: 'detail', id, back: state.view }; render(); scrollTop(); break;
    case 'form-skip': skipDraft(); break;
    case 'storage': openStorage(); break;
    case 'notes': state.view = { type: 'notes' }; render(); scrollTop(); loadNoteEdits(); break;
    case 'note-add': openNoteEditor(); break;
    case 'note-edit': openNoteEditor(el.dataset.v); break;
    case 'admin': state.view = { type: 'admin' }; render(); scrollTop(); break;
    case 'admin-tab': state.adminTab = el.dataset.tab; if (rulesOpen()) openRules(); else render(); scrollTop(); break;
    case 'rule-reload': openRules(); break;
    case 'rule-add': openRuleEditor(undefined, el.dataset.kind); break;
    case 'rule-edit': openRuleEditor(el.dataset.key); break;
    case 'rule-reset':
      if (await confirmDialog({ title: '마지막 업데이트로 되돌릴까요?', message: `${SHIPPED_WHEN} 업데이트 뒤에 고치고 추가하고 지운 것이 모두 취소돼요. 취소한 것은 되살릴 수 없어요.`, ok: '되돌리기', destructive: true })) quickRule(null, shippedEdits, '마지막 업데이트로 되돌렸어요');
      break;
    case 'clear-q': { const qi = document.getElementById('q'); if (qi) { qi.value = ''; qi.focus(); } applyQuery(''); break; }
    case 'show-all': state.showAll = true; render(); break;
    // 전체는 카테고리까지 풀고, 임박과 카테고리는 다시 누르면 풀린다
    case 'filter':
      if (el.dataset.f === 'all') { state.filter = 'all'; state.category = ''; } else state.filter = state.filter === el.dataset.f ? 'all' : el.dataset.f;
      render(); break;
    case 'cat': {
      state.category = el.getAttribute('aria-pressed') === 'true' ? '' : el.dataset.k;
      const left = el.parentElement.scrollLeft;
      await render();
      const row = document.querySelector('.catchips');
      if (row) row.scrollLeft = left; // 옆으로 넘겨 둔 자리를 지킨다
      break;
    }
    case 'fav': { const c = state.coupons.find((x) => x.id === id); await updateCoupon(id, { isFavorite: !c.isFavorite }); await afterChange(); break; }
    case 'used':
      if (await confirmDialog({ title: '사용 완료할까요?', message: '휴지통으로 옮겨지고 30일 뒤에 지워져요. 그 전에는 되돌릴 수 있어요.', ok: '사용 완료' })) {
        await trashCoupon(id, 'used'); leaveDetail(); toast('사용 완료로 옮겼어요'); await afterChange();
      }
      break;
    case 'delete':
      if (await confirmDialog({ title: '휴지통으로 옮길까요?', message: '30일 뒤에 지워져요. 그 전에는 되돌릴 수 있어요.', ok: '옮기기', destructive: true })) {
        await trashCoupon(id, 'deleted'); leaveDetail(); toast('휴지통으로 옮겼어요'); await afterChange();
      }
      break;
    case 'restore-detail':
      await restoreCoupon(id); leaveDetail(true); toast('되돌렸어요'); await afterChange(); break;
    case 'purge-detail':
      if (await confirmDialog({ title: '바로 지울까요?', message: '지우면 되돌릴 수 없어요.', ok: '지우기', destructive: true })) {
        await purgeCoupon(id); leaveDetail(); toast('지웠어요'); await afterChange();
      }
      break;
    case 'edit': {
      const c = state.coupons.find((x) => x.id === id);
      const tu = await thumbUrl(c.imageId);
      state.view = { type: 'form', editId: id, back: state.view?.back, queue: [c], index: 0, draft: { ...c, imageBlob: null, preview: '', hasImage: !!c.imageId, thumbUrl: tu || '' } };
      render(); scrollTop(); break;
    }
    case 'form-cancel': document.activeElement?.blur(); state.view = state.view.editId ? { type: 'detail', id: state.view.editId, back: state.view.back } : null; render(); break;
    case 'form-save': saveForm(); break;
    case 'picture': await changePicture({ useIcon: el.dataset.k === 'icon' }); break;
    case 'category': {
      const k = await pickCategory(state.view.draft.category);
      if (k !== undefined) await changePicture({ category: k });
      break;
    }
    case 'crop': openCropFor(state.view); break;
    case 'original': {
      const ob = await readOriginal(id);
      if (!ob) { toast('원본 이미지를 읽지 못했어요'); break; }
      const url = URL.createObjectURL(ob);
      $overlay.innerHTML = `<div class="viewer"><div class="vbar"><button class="btn btn-icon" data-action="viewer-close" aria-label="닫기">${ico('close')}</button></div><div class="zoomstage"><img src="${url}" alt="쿠폰 원본" draggable="false"></div></div>`;
      zoomable($overlay.querySelector('.zoomstage'), $overlay.querySelector('.zoomstage img'));
      break;
    }
    case 'viewer-close': closeOverlay(); break;
    case 'barcode-full': {
      const c = state.coupons.find((x) => x.id === id);
      const src = el.getAttribute('src');
      if (!c || !src) break;
      $overlay.innerHTML = `<div class="bcfull" data-action="viewer-close"><div class="bcrot"><div class="bchint">화면을 누르면 닫혀요</div><img class="${canStretchBarcode(c) ? 'is-bars' : ''}" src="${src}" alt="바코드 크게"><div class="bcnum">${c.barcodeValue ? esc(groupDigits(c.barcodeValue)) : ''}</div></div></div>`;
      break;
    }
    case 'toggle': {
      if (el.dataset.key === 'notifOn') { await setPush(!state.settings.notifOn); render(); break; }
      const k = el.dataset.key; state.settings[k] = !state.settings[k]; await setSetting(k, state.settings[k]); render(); break; }
    case 'lock-on': if (await setNewPin()) { toast('앱 잠금을 켰어요'); render(); } break;
    case 'lock-change': if (await verifyCurrentPin('PIN 바꾸기') && await setNewPin()) { toast('PIN을 바꿨어요'); render(); } break;
    case 'lock-off':
      if (await verifyCurrentPin('앱 잠금 끄기')) {
        state.settings.lockHash = ''; state.settings.lockSalt = ''; state.settings.lockLen = 0;
        await setSetting('lockHash', ''); await setSetting('lockSalt', ''); await setSetting('lockLen', 0);
        toast('앱 잠금을 껐어요'); render();
      }
      break;
    case 'lock-delay': {
      const v = await pickDialog({ title: '잠그는 시점', options: LOCK_DELAYS, value: state.settings.lockDelay });
      if (v === undefined) break;
      state.settings.lockDelay = v;
      await setSetting('lockDelay', state.settings.lockDelay); render(); break;
    }
    case 'notif-hour': {
      const v = await pickDialog({ title: '알림 시각', options: Array.from({ length: 24 }, (_, h) => [h, hourLabel(h)]), value: state.settings.notifHour });
      if (v === undefined || v === state.settings.notifHour) break;
      state.settings.notifHour = v;
      await setSetting('notifHour', v); await syncPushSettings(); render(); break;
    }
    case 'thr': await setThreshold(Math.min(THRESHOLD_MAX, Math.max(THRESHOLD_MIN, state.settings.threshold + Number(el.dataset.d)))); break;
    case 'thr-input': {
      const range = `${THRESHOLD_MIN}~${THRESHOLD_MAX}`;
      const n = await numberDialog({ title: '임박 기준', message: `만료 며칠 전부터 임박으로 볼까요? (${range}일)`, value: state.settings.threshold, unit: '일', parse: parseThreshold, error: `${range} 사이 숫자로 적어 주세요` });
      if (n !== null) await setThreshold(n);
      break;
    }
    case 'login': doLogin(); break;
    case 'account': state.view = { type: 'account' }; render(); scrollTop(); break;
    case 'account-menu': openAccountSheet(); break;
    case 'logout':
      if (await confirmDialog({ title: '로그아웃할까요?', message: '로그아웃하면 이 폰의 쿠폰을 지울지도 물어봐요.', ok: '로그아웃' })) {
        await refreshPhotoCounts();
        const unsent = state.photos.unsent;
        if (state.pending + unsent > 0 && !(await confirmDialog({ title: '아직 올리지 못한 변경이 있어요', message: `쿠폰 ${state.pending}건, 사진 ${unsent}장이 서버에 올라가지 않았어요. 이 상태에서 로그아웃하면 지운 뒤 복구할 수 없을 수 있어요. 계속할까요?`, ok: '계속', destructive: true }))) break;
        if (state.settings.notifOn) await turnOffPush();
        const wipe = await confirmDialog({ title: '이 폰의 쿠폰도 지울까요?', message: '남겨 두면 같은 계정으로 다시 로그인할 때 그대로 쓰고, 지우면 다시 로그인할 때 서버에서 불러와요. 취소를 누르면 남겨요.', ok: '지우기', destructive: true });
        if (wipe) await wipePhone();
        await fb.logout();
      }
      break;
    case 'erase-all': await eraseAll(); break;
    case 'sync': runSync(true); updateAdmin(true); break;
    case 'update': el.disabled = true; el.textContent = '바꾸는 중…'; applyUpdate(); break;
    default: break;
  }
});

/* ---------- 계정 ---------- */
// 로그아웃과 모두 지우기는 잘못 누르지 않게 화면에 두지 않고, 이메일 줄을 눌러야 나온다
function openAccountSheet() {
  $overlay.innerHTML = `<div class="overlay-scrim" data-action="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="계정"><div class="grabber"></div><div class="sh-title">계정</div>
    <div class="t-footnote acc-mail">${esc(state.user.email)}</div>
    <button class="btn btn-bordered btn-block" data-action="logout">로그아웃</button>
    <div class="acc-erase"><button class="btn btn-filled btn-destructive btn-block" data-action="erase-all">모두 지우기</button>
    <div class="t-footnote">서버와 이 폰의 쿠폰과 사진을 모두 지우고 로그아웃해요. 되돌릴 수 없어요.</div></div>
    <button class="btn btn-plain btn-block mt" data-action="viewer-close">닫기</button></div></div>`;
}
async function wipePhone() {
  await clearLocalData();
  await loadSettings();
  state.coupons = []; state.pending = 0; state.imagesPending = 0;
  urlCache.clear(); barcodeCache.clear();
}
// 서버를 끝까지 지운 것을 확인한 다음에만 이 폰을 지운다. 중간에 실패하거나 앱이 꺼지면
// 폰의 쿠폰이 그대로 남고, 못 올린 것으로 표시돼 있어서 다음 동기화 때 서버에 다시 올라간다.
async function eraseAll() {
  if (erasing) return;
  if (!(await phraseDialog({
    title: '쿠폰을 모두 지울까요?',
    message: ['서버와 이 폰에 있는 쿠폰과 사진이 모두 지워지고 로그아웃돼요. 지우면 되돌릴 수 없어요.', '같은 계정을 쓰는 다른 폰도 그 폰에서 앱을 쓸 때 지워져요.'],
    phrase: ERASE_PHRASE, ok: '모두 지우기',
  }))) return;
  if (!navigator.onLine) { noticeDialog({ title: '인터넷에 연결돼 있지 않아요', message: '서버의 쿠폰까지 지우려면 인터넷이 필요해요. 아직 아무것도 지우지 않았어요.' }); return; }
  showBusy('모두 지우는 중…');
  erasing = true;
  clearTimeout(syncTimer);
  try {
    await markAllUnsent(); // 돌고 있던 동기화도 멈춘다
    while (state.syncing) await new Promise((r) => { setTimeout(r, 100); });
    await stopMovingPhotos();
    await tidying;
    await fb.eraseAccountData(state.user.uid);
    if (state.settings.notifOn) await turnOffPush();
    await wipePhone();
  } catch (e) {
    console.warn('erase failed', e);
    erasing = false;
    await reload();
    render();
    noticeDialog({ title: '다 지우지 못했어요', message: `서버를 지우다가 멈췄어요 (${e?.code || e?.message || 'error'}). 이 폰의 쿠폰은 그대로 있어요. 인터넷을 확인하고 다시 해 주세요.` });
    return;
  }
  const authGone = await fb.deleteAuthUser();
  await fb.logout().catch((e) => console.warn('logout', e));
  erasing = false;
  noticeDialog({ title: '모두 지웠어요', message: `서버와 이 폰의 쿠폰과 사진을 지우고 로그아웃했어요.${authGone ? '' : ' 구글 계정으로 로그인했던 기록은 서버에 남아 있어요.'}` });
}

// 다른 폰에서 '모두 지우기'를 했으면 이 폰의 쿠폰과 사진도 지우고 로그인 화면으로 보낸다. 서버에 올리기 전에 부른다.
const ERASE_CHECK_MS = 24 * 60 * 60 * 1000;
async function leaveIfErased() {
  const { uid } = state.user;
  const at = await withTimeout(fb.fetchErasedAt(uid), 20000);
  if (state.user?.uid !== uid || erasing) return true; // 확인하는 사이 로그아웃했거나 이 폰에서 지우는 중
  if (!(await wasErased(uid, at))) { await setSetting('eraseCheckAt', Date.now()); return false; }
  erasing = true;
  try {
    clearTimeout(syncTimer);
    await stopMovingPhotos();
    await wipePhone();
    state.view = null;
    await fb.logout().catch((e) => console.warn('logout', e));
  } finally { erasing = false; }
  noticeErased();
  return true;
}
function noticeErased() {
  noticeDialog({ title: '다른 폰에서 모두 지웠어요', message: '같은 계정을 쓰는 다른 폰에서 쿠폰을 모두 지워서, 이 폰의 쿠폰과 사진도 지웠어요.' });
}
// 계정까지 지워지면 로그인이 저절로 풀린다. 그때 이 폰에 남은 쿠폰의 주인이 모두 지운 계정이면 함께 지운다.
async function wipeIfOwnerErased() {
  if (erasing || !navigator.onLine) return;
  const uid = await getSetting('ownerUid', null);
  if (!uid || (await db.coupons.count()) === 0) return;
  try {
    if (!(await wasErased(uid, await withTimeout(fb.fetchErasedAt(uid), 20000))) || state.user) return;
    await wipePhone();
    state.view = null;
    render();
    noticeErased();
  } catch (e) { console.warn('erase check', e); }
}

async function doLogin() {
  state.loginError = '';
  try {
    const res = await fb.loginWithGoogle();
    if (res?.user) { state.gate = 'loading'; render(); } // 이어서 onUser가 확인한다
  } catch (e) {
    if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request') {
      state.loginError = '로그인하지 못했어요. 다시 해 주세요';
      console.warn(e);
    }
    render();
  }
}

/* ---------- 시작 ---------- */
// 알림을 눌러 열었을 때(?coupon=아이디) 해당 쿠폰 상세로 간다
function openFromLink() {
  const id = new URLSearchParams(location.search).get('coupon');
  if (!id) return;
  history.replaceState(null, '', location.pathname);
  if (state.coupons.some((c) => c.id === id)) state.view = { type: 'detail', id };
}
// 관리자인지 확인해서 바뀌었으면 설정 화면을 다시 그린다
async function updateAdmin(recheck = false) {
  if (!state.user || !navigator.onLine) return;
  const { uid } = state.user;
  const yes = await refreshAdmin(uid, () => withTimeout(fb.checkAdmin(), 20000), { recheck });
  if (state.user?.uid !== uid || state.admin === yes) return;
  state.admin = yes;
  showScreenHud();
  if (state.tab === 'settings' && (!state.view || state.view.type === 'admin' || state.view.type === 'notes' || state.view.type === 'storage' || state.view.type === 'account')) render();
}
async function onUser(user) {
  state.user = user ? { uid: user.uid, email: user.email } : null;
  state.admin = false;
  if (!user) { if (state.view?.type === 'account') state.view = null; state.gate = 'login'; render(); await wipeIfOwnerErased(); return; }
  let allowed = await getSetting(`allowed:${user.uid}`, false);
  if (!allowed) {
    // 로그인 직후 서버에서 허용 여부를 확인하는 동안 로그인 화면이 그대로 보이면
    // 안 된 것처럼 보여서 다시 누르게 된다. 확인 중 화면을 먼저 보여 준다.
    state.gate = 'loading';
    render();
    try {
      const r = await withTimeout(fb.checkAllowed(user.uid), 25000);
      if (r === 'denied') { state.gate = 'denied'; render(); return; }
      allowed = true;
      await setSetting(`allowed:${user.uid}`, true);
    } catch (e) {
      // 확인을 못 하면 서버 데이터는 못 보지만, 이 폰의 쿠폰은 막지 않는다.
      console.warn('allow check failed', e);
      state.gate = 'login';
      state.loginError = `서버에 연결하지 못했어요 (${e?.code || e?.message || 'error'}). 다시 로그인해 주세요`;
      render();
      return;
    }
  }
  // 이 폰의 쿠폰이 다른 계정 것이면 섞이지 않게 먼저 정리한다
  const owner = decideOwner({ ownerUid: await getSetting('ownerUid', null), uid: user.uid, hasLocalCoupons: (await db.coupons.count()) > 0 });
  if (owner === 'conflict') {
    const wipe = await confirmDialog({ title: '다른 계정의 쿠폰이 남아 있어요', message: '이 폰에는 이전에 로그인한 계정의 쿠폰이 있어요. 섞이지 않게 지우고, 지금 계정의 쿠폰을 불러올까요?', ok: '지우고 불러오기', destructive: true });
    if (!wipe) { await fb.logout(); return; }
    await clearLocalData();
    await loadSettings();
  }
  if (owner !== 'same') {
    // 이 폰에서 새로 시작하는 계정이다. 전에 모두 지운 적이 있어도 지금부터 넣는 쿠폰은 지우지 않게 기억해 둔다
    try { await rememberErase(user.uid, await withTimeout(fb.fetchErasedAt(user.uid), 20000)); } catch (e) {
      console.warn('erase check failed', e);
      state.gate = 'login';
      state.loginError = `서버에 연결하지 못했어요 (${e?.code || e?.message || 'error'}). 다시 로그인해 주세요`;
      render();
      return;
    }
  }
  await setSetting('ownerUid', user.uid);
  state.admin = await rememberedAdmin(user.uid);
  applyRules(await currentRules(shippedRules));
  state.gate = 'app';
  await reload();
  openFromLink();
  render();
  autoSync();
  updateAdmin();
}

async function boot() {
  render();
  try {
    state.persisted = (await navigator.storage?.persist?.()) ?? null;
    state.usage = await navigator.storage?.estimate?.();
  } catch { /* 지원 안 함 */ }
  await loadSettings();
  lockNow(); // 켜 둔 경우 시작하자마자 잠금 화면
  try { await purgeExpiredTrash(); } catch (e) { console.warn(e); }
  await reload();

  window.addEventListener('online', () => autoSync());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    if (document.visibilityState === 'visible') {
      if (state.settings.lockHash && shouldLock(hiddenAt, Date.now(), state.settings.lockDelay)) lockNow();
      hiddenAt = null;
    }
    if (document.visibilityState === 'visible') { autoSync(); checkUpdate(); if (state.view?.type === 'detail') manageWakeLock(true); }
  });

  if (!fb.firebaseConfigured) { state.gate = 'app'; openFromLink(); render(); }
  else {
    fb.redirectResult().catch(() => {});
    fb.watchAuth(onUser);
  }
  registerSW();
}
function registerSW() {
  if (!import.meta.env.PROD) return;
  navigator.serviceWorker?.register(`${import.meta.env.BASE_URL}sw.js`).catch((e) => console.warn('sw', e));
  checkUpdate();
  setInterval(() => { if (document.visibilityState === 'visible') checkUpdate(); }, CHECK_EVERY_MS);
}
async function checkUpdate() {
  if (!import.meta.env.PROD || state.update) return;
  state.update = await findUpdate(`${import.meta.env.BASE_URL}version.json`, __VERSION__);
  if (state.update) renderAfterSync();
}

['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault()));
// 시계를 누르면 보던 화면을 맨 위로 올린다. 창이나 잠금 화면이 떠 있으면 뒤 화면은 그대로 둔다
function onStatusTap() {
  if (sorting || !$lock.hidden || $overlay.firstChild) return;
  const screen = $app.querySelector(':scope > .screen');
  if (screen) scrollToTop(screen, { smooth: !window.matchMedia('(prefers-reduced-motion: reduce)').matches });
}
// 위의 저장을 눌러도 적던 칸을 떠나지 않게 한다. 저장이 안 되면 바로 이어서 고칠 수 있다
$app.addEventListener('mousedown', (e) => { if (e.target.closest('.quicksave')) e.preventDefault(); });
// 등록과 고치기에서 적을 칸을 누르면, 키보드에 가리지 않게 이름표까지 위로 올린다
function onType(field) {
  const screen = field?.closest('.screen');
  if (screen && $app.querySelector(':scope > .savebar')) liftField(screen, field.closest('.field') || field);
}
lockPage({ onType, onStatusTap: navigator.standalone === true ? onStatusTap : null }); // navigator.standalone은 iPhone 홈 화면 앱에서만 true
boot();
