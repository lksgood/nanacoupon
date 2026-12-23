// 앱 관리자가 고친 분류 기준. 배포할 때 앱 파일(src/shop-rules.json)로 넣어서, 다른 폰은 서버를 읽지 않는다(2026-12-23 사용자 결정).
// 관리자 폰에는 고친 기준과 그 시각을 남겨 두고, 앱에 든 것보다 나중이면 그것을 쓴다.
import { getSetting, setSetting } from './db.js';
import { cleanRuleEdits } from './shopRules.js';

export const keepRules = (items, at) => setSetting('shopRules', { items, at });

// shipped: 앱에 넣어 온 기준 { updatedAt, items }
export async function currentRules(shipped) {
  const saved = await getSetting('shopRules', null);
  return cleanRuleEdits(saved?.at >= (shipped.updatedAt || 0) ? saved.items : shipped.items);
}
