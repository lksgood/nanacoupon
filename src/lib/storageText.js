// 설정 > 내 저장 공간의 '사용량' 글자. 값은 navigator.storage.estimate()가 준 것이다.
// usage는 이 앱이 이 폰에 쓰는 양, quota는 브라우저가 이 앱에 허용하는 한도다. 폰 전체 용량은 앱에서 알 수 없다.
const MB = 1024 * 1024;
const GB = 1024 * MB;

export function storageText(estimate) {
  if (!estimate) return '확인 중';
  const { usage = 0, quota = 0 } = estimate;
  const used = (usage / MB).toFixed(1);
  // 1023.96MB처럼 반올림하면 1024.0MB가 되는 값도 GB로 보인다
  const usedText = Number(used) < 1024 ? `${used}MB` : `${(usage / GB).toFixed(1)}GB`;
  return `${usedText} / ${(quota / GB).toFixed(1)}GB`;
}
