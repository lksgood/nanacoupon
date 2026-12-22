// 배포할 때 앱보다 먼저 글자 읽기 파일의 예비를 사진 저장소에 올린다. 같은 내용이 이미 있으면 건너뛴다.
// GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 키 파일)가 필요하다. 쿠폰 사진(users/)은 건드리지 않는다.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ocrEntries } from './ocr-files.mjs';

const BUCKET = 'nanacoupon.firebasestorage.app';
const API = 'https://storage.googleapis.com';

async function accessToken(key) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/devstorage.read_write', aud: key.token_uri, iat: now, exp: now + 600 })}`;
  const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')}`;
  const res = await fetch(key.token_uri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!res.ok) throw new Error(`로그인 실패 ${res.status}`);
  return (await res.json()).access_token;
}

/** 없는 파일만 올린다. 올린 경로를 돌려준다 */
export async function uploadMissing(entries, token, get = fetch) {
  const auth = { Authorization: `Bearer ${token}` };
  const uploaded = [];
  for (const e of entries) {
    const seen = await get(`${API}/storage/v1/b/${BUCKET}/o/${encodeURIComponent(e.path)}?fields=size`, { headers: auth });
    if (seen.ok) continue;
    if (seen.status !== 404) throw new Error(`확인 실패 ${seen.status} ${e.path}`);
    const boundary = 'nanacoupon-ocr';
    const meta = { name: e.path, contentType: 'application/gzip', cacheControl: 'public, max-age=31536000, immutable' };
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/gzip\r\n\r\n`),
      e.body, Buffer.from(`\r\n--${boundary}--`),
    ]);
    const res = await get(`${API}/upload/storage/v1/b/${BUCKET}/o?uploadType=multipart&ifGenerationMatch=0`, { method: 'POST', headers: { ...auth, 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
    if (!res.ok && res.status !== 412) throw new Error(`올리기 실패 ${res.status} ${e.path}`); // 412: 그 사이 다른 배포가 올렸다
    uploaded.push(e.path);
  }
  return uploaded;
}

if (import.meta.main ?? process.argv[1]?.endsWith('upload-ocr.mjs')) {
  const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  const entries = ocrEntries();
  const up = await uploadMissing(entries, await accessToken(key));
  console.log(`글자 읽기 파일 ${entries.length}개 중 ${up.length}개를 새로 올렸어요`, up);
}
