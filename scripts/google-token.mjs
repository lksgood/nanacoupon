// 서비스 계정 키(GOOGLE_APPLICATION_CREDENTIALS 파일)로 구글 API 토큰을 받는다. 배포할 때만 쓴다.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

export async function accessToken(scope) {
  const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope: `https://www.googleapis.com/auth/${scope}`, aud: key.token_uri, iat: now, exp: now + 600 })}`;
  const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')}`;
  const res = await fetch(key.token_uri, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!res.ok) throw new Error(`로그인 실패 ${res.status}`);
  return (await res.json()).access_token;
}
