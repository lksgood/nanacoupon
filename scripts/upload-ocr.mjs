// 배포할 때 앱보다 먼저 글자 읽기 파일의 예비를 사진 저장소에 올린다. 같은 내용이 이미 있으면 건너뛴다.
// GOOGLE_APPLICATION_CREDENTIALS(서비스 계정 키 파일)가 필요하다. 쿠폰 사진(users/)은 건드리지 않는다.
import { accessToken } from './google-token.mjs';
import { ocrEntries } from './ocr-files.mjs';

const BUCKET = 'nanacoupon.firebasestorage.app';
const API = 'https://storage.googleapis.com';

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
  const entries = ocrEntries();
  const up = await uploadMissing(entries, await accessToken('devstorage.read_write'));
  console.log(`글자 읽기 파일 ${entries.length}개 중 ${up.length}개를 새로 올렸어요`, up);
}
