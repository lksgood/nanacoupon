// 앱 관리자 화면의 '분류 기준' 탭. 글자만 만들고, 누르는 일은 main.js가 맡는다.
import { CATEGORIES, categoryOf } from './categories.js';
import { changedRules, deletedRules, mergeRules, ruleTitle } from './shopRules.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// body와 lines는 이미 안전하게 바꾼 글
// 상품권은 1번 목록에만 있다
const CHOICES = CATEGORIES.filter((c) => c.key !== 'giftcard');
const bold = (s) => `<b>${esc(s)}</b>`;
const list = (words) => esc(words.join(', ') || '없음');
const row = (r, body, lines, mark) => `<li class="row clickable" role="button" data-action="rule-edit" data-key="${esc(r.key)}"${r.name ? ` data-find="${esc([r.name, ...r.also, ...r.items].join(' ').toLowerCase())}"` : ''}><span class="rule-text">${body}${mark ? ` <small class="rule-mark">${mark}</small>` : ''}${lines.map((l) => `<span class="sub">${l}</span>`).join('')}</span></li>`;

// shipped는 마지막 업데이트로 나간 기준. 그 뒤에 고친 것만 표시하고 되돌린다. when은 그 업데이트의 버전과 날짜
export function ruleRowsHtml(edits, shipped = {}, when = '') {
  const changed = new Set(changedRules(edits, shipped));
  const rowOf = (r, body, lines = []) => row(r, body, lines, !changed.has(r.key) ? '' : r.state === 'added' && !shipped[r.key] ? '추가함' : '고침');
  const rules = mergeRules(edits);
  const gifts = rules.filter((r) => r.gift);
  const gone = (kind, title) => {
    const rows = deletedRules(edits).filter((r) => r.key.startsWith(kind));
    return rows.length ? `<div class="section-header">${title}</div><ul class="list is-inset">${rows.map((r) => `<li class="row"><span class="rule-text">${esc(r.name)}</span><button class="btn btn-bordered btn-sm" data-action="rule-restore" data-key="${esc(r.key)}" aria-label="${esc(r.name)} 되살리기">되살리기</button></li>`).join('')}</ul>` : '';
  };
  const kinds = CHOICES.map((c) => rules.find((r) => r.key === `kind:${c.key}`)).filter(Boolean);
  const shopLines = (r) => [r.also.length && `${bold('다른 표기:')} ${list(r.also)}`, r.items?.length && `${bold('상품:')} ${list(r.items)}`].filter(Boolean);
  const shops = CHOICES.map((c) => {
    const own = rules.filter((r) => r.name && r.category === c.key);
    return own.length ? `<div class="rule-group"><div class="section-header">${c.label}</div><ul class="list is-inset">${own.map((r) => rowOf(r, bold(r.name), shopLines(r))).join('')}</ul></div>` : '';
  }).join('');
  return `<div class="section-footer">쿠폰을 넣을 때 1번부터 차례로 보고, 먼저 맞는 것으로 정해요. 줄을 누르면 고치거나 지울 수 있어요.</div>
    <div class="section-header">1. 상품권</div>
    <div class="pad rule-tools"><button class="btn btn-bordered btn-block" data-action="rule-add" data-kind="gift">상품권 추가</button></div>
    ${gifts.length ? `<ul class="list is-inset">${gifts.map((r) => rowOf(r, bold(r.gift), shopLines(r))).join('')}</ul>` : ''}
    <div class="section-footer">여기 있는 이름의 상품권과 금액권은 모두 상품권이에요. 2번에 같은 이름이 있어도 1번이 먼저예요.<br>여기에 없는 업체는 상품권도 2번의 카테고리로 들어가요. 예: CU 상품권은 편의점</div>
    ${gone('gift:', '지운 상품권')}
    <div class="section-header">2. 업체 이름</div>
    <div class="pad rule-tools"><label class="searchbar"><input id="rule-q" type="search" placeholder="업체 찾기" aria-label="업체 찾기" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label><button class="btn btn-bordered btn-block" data-action="rule-add">업체 추가</button></div>
    ${shops}<div class="section-footer hidden" id="rule-none">찾는 업체가 없어요. 업체 추가로 넣어 주세요.</div>
    ${gone('shop:', '지운 업체')}
    <div class="section-header">3. 상품 낱말</div>
    <div class="pad rule-tools"><button class="btn btn-bordered btn-block" data-action="rule-add" data-kind="words">상품 낱말 추가</button></div>
    ${kinds.length ? `<ul class="list is-inset">${kinds.map((r) => rowOf(r, bold(categoryOf(r.category).label), [list(r.words)])).join('')}</ul>` : ''}
    <div class="section-footer">업체를 모를 때 상품 이름에 이 낱말이 있으면 그 카테고리예요.</div>
    ${gone('kind:', '지운 상품 낱말')}
    <div class="section-header">4. 그래도 모르면</div><div class="section-footer">3만원권이나 상품권이라고 적혀 있으면 상품권, 아니면 비워 둬요.</div>
    ${changed.size ? `<div class="pad"><button class="btn btn-bordered btn-destructive btn-block" data-action="rule-reset">마지막 업데이트로 되돌리기</button></div>
    <div class="section-footer">되돌리면 ${esc(when)} 업데이트에 담긴 기준으로 돌아가요.</div>` : `<div class="section-footer">지금 기준은 ${esc(when)} 업데이트에 담긴 그대로예요.</div>`}
    <div class="section-footer">고친 기준은 이 폰에 바로 적용되고, 다른 폰에는 다음 앱 업데이트 때 같이 적용돼요. 이미 등록한 쿠폰은 바뀌지 않아요.</div>`;
}

const area = (label, name, list, rows, help = '') => `<div class="field"><span class="lbl">${label}</span><label class="texteditor"><textarea name="${name}" rows="${rows}" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="${label}">${esc(list.join(', '))}</textarea></label>${help ? `<span class="help">${help}</span>` : ''}</div>`;

// 고치는 창. rule이 없으면 추가하는 창이고, kind가 'gift'면 상품권, 'words'면 상품 낱말, 아니면 업체. canUndo면 되돌리기 단추가 있다
export function ruleFormHtml(rule, kind = '', canUndo = false) {
  const isGift = rule ? !!rule.gift : kind === 'gift';
  const isShop = rule ? !!rule.name : !kind;
  const what = isGift ? '상품권' : isShop ? '업체' : '상품 낱말';
  const heading = rule ? ruleTitle(rule) : `${what} 추가`;
  const names = rule ? '' : `<div class="field"><span class="lbl">${what} 이름</span><label class="textfield"><input name="name" autocomplete="off" maxlength="20" aria-label="${what} 이름"></label></div>`;
  const also = area('다른 표기 (쉼표로 나눠요)', 'also', rule?.also || [], 2);
  const category = `<div class="field"><span class="lbl">카테고리</span><label class="textfield"><select name="category" aria-label="카테고리">${rule ? '' : '<option value="">골라 주세요</option>'}${CHOICES.map((c) => `<option value="${c.key}"${c.key === rule?.category ? ' selected' : ''}>${c.label}</option>`).join('')}</select></label></div>`;
  const body = isGift ? `${names}${also}`
    : isShop ? `${names}${category}${also}${area('이 업체에만 있는 상품', 'items', rule?.items || [], 2)}`
      : !rule ? `${category}${area('낱말 (쉼표로 나눠요)', 'words', [], 3, '이미 있는 카테고리를 고르면 그 줄에 더해요.')}`
        : area('낱말 (쉼표로 나눠요)', 'words', rule.words, 6, '모두 지우면 이 기준을 쓰지 않아요.');
  return `<div class="overlay-scrim center note-scrim"><form class="alert is-wide noteform" role="dialog" aria-modal="true" aria-label="${esc(heading)}" novalidate>
    <div class="al-body"><div class="al-title">${esc(heading)}</div>${body}
    ${canUndo ? '<button type="button" class="btn btn-plain btn-block" data-r="undo">마지막 업데이트로 되돌리기</button>' : ''}
    <div class="al-msg is-error" data-role="msg" role="alert"></div></div>
    <div class="al-actions"><button type="button" data-r="0">취소</button>${rule ? '<button type="button" class="is-destructive" data-r="del">지우기</button>' : ''}<button type="submit">저장</button></div></form></div>`;
}
