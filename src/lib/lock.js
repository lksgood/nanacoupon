// 앱 잠금: 새 PIN은 4자리나 6자리(예전에 정한 5자리도 계속 맞는다). 값 자체는 저장하지 않고 소금을 섞은 해시만 저장한다.
export const PIN_MIN = 4;
export const PIN_MAX = 6;
export const PIN_LENGTHS = [4, 6]; // 새로 정할 때 고르는 자릿수
export const MAX_TRIES = 5; // 이만큼 틀리면 잠깐 쉰다
export const COOLDOWN_MS = 30 * 1000;

export const isValidPin = (pin) => typeof pin === 'string' && /^\d+$/.test(pin) && pin.length >= PIN_MIN && pin.length <= PIN_MAX;

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

export function newSalt() {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}

export async function hashPin(pin, saltHex) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(saltHex), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return toHex(bits);
}

export async function verifyPin(pin, saltHex, hashHex) {
  if (!isValidPin(pin) || !saltHex || !hashHex) return false;
  return (await hashPin(pin, saltHex)) === hashHex;
}

// 백그라운드에 있다 돌아왔을 때 잠글지. delaySec 0이면 나갔다 오면 바로 잠근다.
export function shouldLock(hiddenAt, now, delaySec) {
  if (hiddenAt == null) return false;
  return now - hiddenAt >= delaySec * 1000;
}

// 틀린 횟수가 한도에 닿으면 쉬는 시간이 끝날 때까지 시도를 막는다. 남은 ms(0이면 시도 가능)
export function cooldownLeft(tries, lastFailAt, now) {
  if (tries < MAX_TRIES || lastFailAt == null) return 0;
  return Math.max(0, lastFailAt + COOLDOWN_MS - now);
}
