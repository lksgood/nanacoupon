// '모두 지우기'는 되돌릴 수 없어서, 이 문장을 직접 적어야 지울 수 있다.
export const ERASE_PHRASE = '모두 삭제';

// 띄어쓰기는 보지 않는다. 자판에 따라 한글이 자모로 나뉘어 들어올 수 있어서 합친 글자로 바꿔 비교한다.
const plain = (s) => String(s ?? '').normalize('NFC').replace(/\s/g, '');
export const matchesPhrase = (typed, phrase = ERASE_PHRASE) => plain(typed) === plain(phrase);
