import { describe, it, expect, vi } from 'vitest';
import { isNewer, findUpdate, applyUpdate } from '../src/lib/appUpdate.js';

const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

describe('새 버전 확인', () => {
  it('자리마다 숫자로 비교한다', () => {
    expect(isNewer('0.9.4', '0.9.3')).toBe(true);
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.9.3', '0.9.3')).toBe(false);
    expect(isNewer('0.9.2', '0.9.3')).toBe(false);
  });
  it('형식이 이상하면 새 버전으로 보지 않는다', () => {
    for (const v of [undefined, null, '', 'abc', '1.0', '1.0.0-beta']) expect(isNewer(v, '0.9.3')).toBe(false);
  });
  it('서버 버전이 높을 때만 번호를 돌려준다', async () => {
    expect(await findUpdate('u', '0.9.3', reply({ version: '0.9.4' }))).toBe('0.9.4');
    expect(await findUpdate('u', '0.9.4', reply({ version: '0.9.4' }))).toBeNull();
  });
  it('오프라인이거나 파일이 없거나 깨져도 조용히 넘어간다', async () => {
    expect(await findUpdate('u', '0.9.3', async () => { throw new Error('offline'); })).toBeNull();
    expect(await findUpdate('u', '0.9.3', reply({}, false))).toBeNull();
    expect(await findUpdate('u', '0.9.3', async () => ({ ok: true, json: async () => { throw new Error('html'); } }))).toBeNull();
  });
});

describe('바로 업데이트', () => {
  const swWith = (waiting, onPost) => {
    const t = new EventTarget();
    t.getRegistration = async () => ({ waiting: waiting ? { postMessage: (m) => onPost(m, t) } : null });
    return t;
  };
  it('기다리는 서비스 워커가 바뀐 뒤 새로고침한다', async () => {
    const order = [];
    const sw = swWith(true, (m, t) => { order.push(m); setTimeout(() => { order.push('changed'); t.dispatchEvent(new Event('controllerchange')); }, 5); });
    await applyUpdate({ sw, reload: () => order.push('reload') });
    expect(order).toEqual(['skip-waiting', 'changed', 'reload']);
  });
  it('서비스 워커가 없거나, 안 바뀌거나, 오류가 나도 새로고침한다', async () => {
    for (const sw of [undefined, swWith(false), swWith(true, () => {}), { getRegistration: async () => { throw new Error('x'); } }]) {
      const reload = vi.fn();
      await applyUpdate({ sw: sw ?? null, reload, waitMs: 5 });
      expect(reload).toHaveBeenCalledTimes(1);
    }
  });
});
