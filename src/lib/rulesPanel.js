// 앱 관리자 화면의 '분류 기준' 탭. 글자만 만들고, 누르는 일은 main.js가 맡는다.
import { CATEGORIES, categoryOf } from './categories.js';
import { deletedRules, mergeRules } from './shopRules.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mark = (r) => (r.state === 'edited' ? ' <small class="rule-mark">고침</small>' : r.state === 'added' ? ' <small class="rule-mark">추가함</small>' : '');
// body와 lines는 이미 안전하게 바꾼 글
const bold = (s) => `<b>${esc(s)}</b>`;
const list = (words) => esc(words.join(', ') || '없음');
const row = (r, body, lines = []) => `<li class="row clickable" role="button" data-action="rule-edit" data-key="${esc(r.key)}"${r.name ? ` data-find="${esc([r.name, ...r.also, ...r.items].join(' ').toLowerCase())}"` : ''}><span class="rule-text">${body}${mark(r)}${lines.map((l) => `<span class="sub">${l}</span>`).join('')}</span></li>`;

export function ruleRowsHtml(edits) {
  const rules = mergeRules(edits);
  const pure = rules.find((r) => r.key === 'pure');
  const gone = deletedRules(edits);
  const shopLines = (r) => [r.also.length && `${bold('다른 표기:')} ${list(r.also)}`, r.items.length && `${bold('상품:')} ${list(r.items)}`, r.voucher && r.category !== 'giftcard' && bold('금액권이면 상품권')].filter(Boolean);
  const shops = CATEGORIES.map((c) => {
    const own = rules.filter((r) => r.name && r.category === c.key);
    return own.length ? `<div class="rule-group"><div class="section-header">${c.label}</div><ul class="list is-inset">${own.map((r) => row(r, bold(r.name), shopLines(r))).join('')}</ul></div>` : '';
  }).join('');
  return `<div class="section-footer">쿠폰을 넣을 때 1번부터 차례로 보고, 먼저 맞는 것으로 정해요. 줄을 누르면 고칠 수 있어요.</div>
    <div class="section-header">1. 항상 상품권인 이름</div><ul class="list is-inset">${row(pure, list(pure.words))}</ul>
    <div class="section-footer">이 이름 뒤에 상품권이나 금액권이 붙으면, 쓰는 가게가 CU여도 상품권이에요.</div>
    <div class="section-header">2. 업체 이름</div>
    <div class="pad rule-tools"><label class="searchbar"><input id="rule-q" type="search" placeholder="업체 찾기" aria-label="업체 찾기" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label><button class="btn btn-bordered btn-block" data-action="rule-add">업체 추가</button></div>
    ${shops}<div class="section-footer hidden" id="rule-none">찾는 업체가 없어요. 업체 추가로 넣어 주세요.</div>
    ${gone.length ? `<div class="section-header">지운 업체</div><ul class="list is-inset">${gone.map((r) => `<li class="row"><span class="rule-text">${esc(r.name)}</span><button class="btn btn-bordered btn-sm" data-action="rule-restore" data-key="${esc(r.key)}" aria-label="${esc(r.name)} 되살리기">되살리기</button></li>`).join('')}</ul>` : ''}
    <div class="section-header">3. 상품 낱말</div><ul class="list is-inset">${rules.filter((r) => r.key.startsWith('kind:')).map((r) => row(r, bold(categoryOf(r.category).label), [list(r.words)])).join('')}</ul>
    <div class="section-footer">업체를 모를 때 상품 이름에 이 낱말이 있으면 그 카테고리예요.</div>
    <div class="section-header">4. 그래도 모르면</div><div class="section-footer">3만원권이나 상품권이라고 적혀 있으면 상품권, 아니면 비워 둬요.</div>
    ${Object.keys(edits).length ? '<div class="pad"><button class="btn btn-bordered btn-destructive btn-block" data-action="rule-reset">처음 기준으로 되돌리기</button></div>' : ''}
    <div class="section-footer">고친 기준은 이 폰에 바로 적용되고, 다른 폰에는 다음 앱 업데이트 때 같이 적용돼요. 이미 등록한 쿠폰은 바뀌지 않아요.</div>`;
}

const area = (label, name, list, rows, help = '') => `<div class="field"><span class="lbl">${label}</span><label class="texteditor"><textarea name="${name}" rows="${rows}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="${label}">${esc(list.join(', '))}</textarea></label>${help ? `<span class="help">${help}</span>` : ''}</div>`;

// 고치는 창. rule이 없으면 새 업체
export function ruleFormHtml(rule) {
  const isShop = !rule || !!rule.name;
  const heading = !rule ? '업체 추가' : isShop ? rule.name : rule.key === 'pure' ? '항상 상품권인 이름' : `${categoryOf(rule.category).label} 상품 낱말`;
  const body = isShop ? `${rule ? '' : '<div class="field"><span class="lbl">업체 이름</span><label class="textfield"><input name="name" autocomplete="off" maxlength="20" aria-label="업체 이름"></label></div>'}
    <div class="field"><span class="lbl">카테고리</span><label class="textfield"><select name="category" aria-label="카테고리">${rule ? '' : '<option value="">골라 주세요</option>'}${CATEGORIES.map((c) => `<option value="${c.key}"${c.key === rule?.category ? ' selected' : ''}>${c.label}</option>`).join('')}</select></label></div>
    <label class="rule-check"><input type="checkbox" name="voucher"${rule?.voucher ? ' checked' : ''}><span>금액권이나 상품권이면 상품권으로</span></label>
    ${area('다른 표기 (쉼표로 나눠요)', 'also', rule?.also || [], 2)}
    ${area('이 업체에만 있는 상품', 'items', rule?.items || [], 2)}`
    : area('낱말 (쉼표로 나눠요)', 'words', rule.words, 6, '모두 지우면 이 기준을 쓰지 않아요.');
  return `<div class="overlay-scrim center note-scrim"><form class="alert is-wide noteform" role="dialog" aria-modal="true" aria-label="${esc(heading)}" novalidate>
    <div class="al-body"><div class="al-title">${esc(heading)}</div>${body}
    ${rule?.state === 'edited' ? '<button type="button" class="btn btn-plain btn-block" data-r="undo">처음 기준으로</button>' : ''}
    <div class="al-msg is-error" data-role="msg" role="alert"></div></div>
    <div class="al-actions"><button type="button" data-r="0">취소</button>${rule?.name ? '<button type="button" class="is-destructive" data-r="del">지우기</button>' : ''}<button type="submit">저장</button></div></form></div>`;
}
