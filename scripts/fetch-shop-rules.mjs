// 배포할 때 앱을 만들기 전에, 앱 관리자가 고친 분류 기준(shopRules/edits)을 앱 파일 src/shop-rules.json에 담는다.
// 못 읽으면 고친 기준이 빠진 앱이 나가지 않게 배포를 멈춘다. GOOGLE_APPLICATION_CREDENTIALS가 필요하다.
import { writeFileSync } from 'node:fs';
import { cleanRuleEdits } from '../src/lib/shopRules.js';
import { accessToken } from './google-token.mjs';

const DOC = 'https://firestore.googleapis.com/v1/projects/nanacoupon/databases/(default)/documents/shopRules/edits';

// Firestore REST 값에서 기준에 쓰는 종류만 푼다
function plain(v) {
  if (v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain(x)]));
  if (v.arrayValue) return (v.arrayValue.values || []).map(plain);
  return v.stringValue ?? v.booleanValue ?? null;
}

export async function readShopRules(token, get = fetch) {
  const res = await get(DOC, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return { updatedAt: 0, items: {} }; // 아직 고친 적이 없다
  if (!res.ok) throw new Error(`분류 기준을 읽지 못했어요 ${res.status}`);
  const { fields } = await res.json();
  return { updatedAt: Date.parse(fields.updatedAt.timestampValue), items: cleanRuleEdits(plain(fields.items)) };
}

if (import.meta.main ?? process.argv[1]?.endsWith('fetch-shop-rules.mjs')) {
  const rules = await readShopRules(await accessToken('datastore'));
  writeFileSync(new URL('../src/shop-rules.json', import.meta.url), `${JSON.stringify(rules, null, 2)}\n`);
  console.log(`고친 분류 기준 ${Object.keys(rules.items).length}개를 앱에 담았어요`);
}
