// 앱 관리자가 고친 분류 기준을 폰에 기억해 둔다. 쿠폰을 넣을 때 쓰고, 서버는 앱이 업데이트된 뒤 한 번만 읽는다.
// 그래서 고친 기준을 다른 폰에도 보내려면 앱 버전을 올려 배포한다(2026-12-23 사용자 결정).
import { getSetting, setSetting } from './db.js';
import { cleanRuleEdits } from './shopRules.js';

const read = () => getSetting('shopRules', null);

export const savedRules = async () => cleanRuleEdits((await read())?.items);
export const keepRules = (items, version) => setSetting('shopRules', { items, version });

// ask(): 서버의 고친 기준. 못 받으면 폰에 남은 것을 쓴다. force는 관리 화면처럼 지금 값이 꼭 필요할 때이고, 못 받으면 오류를 낸다
export async function refreshRules(ask, { version, force = false }) {
  const saved = await read();
  if (!force && saved?.version === version) return cleanRuleEdits(saved.items);
  try {
    const items = cleanRuleEdits(await ask());
    await keepRules(items, version);
    return items;
  } catch (e) {
    if (force) throw e;
    console.warn('shop rules', e);
    return cleanRuleEdits(saved?.items);
  }
}
