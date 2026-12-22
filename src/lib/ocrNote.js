// 사진 글자 읽기 안내 글. 파일을 받는 중인지, 이 폰에 있는 것을 쓰는지 알 수 있게 한다.
const mb = (n) => (n / 1024 / 1024).toFixed(1);

export function ocrRunningText(s) {
  if (s?.step === 'download') return `글자 읽기 파일을 받고 있어요 (${mb(s.received)}\u00a0/\u00a0${mb(s.total)}MB). 이 폰에 없을 때 한 번만 받아요. 그동안 직접 적어도 돼요.`;
  if (s?.step === 'read' && s.downloaded) {
    return s.saved
      ? '글자 읽기 파일을 다 받아서 이 폰에 저장했어요. 이제 사진에서 글자를 읽는 중이에요.'
      : '사진에서 글자를 읽는 중이에요. 저장 공간이 없어서 글자 읽기 파일을 이 폰에 남기지 못했어요. 다음에 다시 받아요.';
  }
  if (s?.step === 'read') return '사진에서 글자를 읽는 중이에요. 이 폰에 있는 파일을 써서 새로 받지 않아요. 그동안 직접 적어도 돼요.';
  return '사진에서 글자를 읽을 준비를 하고 있어요. 그동안 직접 적어도 돼요.';
}

export const ocrFailedText = (why) => (why === 'download'
  ? '글자 읽기 파일을 받지 못했어요. 인터넷이 될 때 사진을 다시 골라 주세요. 지금은 직접 적어도 돼요.'
  : '글자를 읽지 못했어요. 직접 적어 주세요.');
