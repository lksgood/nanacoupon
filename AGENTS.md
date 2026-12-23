# AGENTS.md (나나쿠폰)

GPT·Codex·Claude와 사람이 작업 전에 읽는 공통 안내예요. 문서마다 기준 위치가 하나씩 있고, 같은 내용을 여러 곳에 쓰지 않고 서로 가리켜요.

| 알고 싶은 것 | 기준 문서 |
| --- | --- |
| 지금 만든 것, 정한 것(날짜), 확인이 필요한 것, 화면 구성 | [docs/기획서.md](docs/기획서.md) |
| 지금 하는 일, 끝난 일, 남은 일, 고칠 점, 작업 순서 | [docs/작업현황.md](docs/작업현황.md) |
| 왜 이렇게 정했는지, 아직 안 정한 것 | [docs/결정사항.md](docs/결정사항.md) |
| 앱에 보이는 짧은 업데이트 노트 | [release-notes.json](release-notes.json) |
| 버전별로 바뀐 자세한 내용 | [docs/변경기록.md](docs/변경기록.md) |
| 예전 기획(보관) | [docs/기획서_v1_보관.md](docs/기획서_v1_보관.md) |

## 앱 개요

나나쿠폰은 가족 2명이 쓰는 기프티콘 보관 앱이에요. iPhone 홈 화면에 추가해서 쓰는 PWA이고, 쿠폰은 각자 따로 봐요(공유 없음). 쿠폰 사진에서 바코드와 유효기간을 읽어 보관하고, 만료 전에 알려 줘요. 주소는 https://nanacoupon.web.app 이에요.

## 기술 스택

- 앱: Vite + 바닐라 JS(프레임워크 없음), 화면은 `src/main.js`에서 문자열로 그려요. 스타일은 `src/tokens.css`(디자인 시스템)와 `src/app.css`. 글자 크기는 `--fs-*`, 누르는 곳은 `--target-min`(44px) 이상만 써요(`test/typography.test.js`가 확인). 페이지는 스크롤하지 않고 `.screen` 칸만 스크롤해요. 늘 보여야 하는 위쪽 줄과 저장 버튼은 `.screen` 밖(`.topbar`, `.savebar`)에 그려요. `position:fixed`와 `window.scrollTo`는 쓰지 않아요(`src/lib/appShell.js`)
- 기기 저장: Dexie(IndexedDB). 기기가 항상 먼저고, 로그인하면 서버에 백업(평소에는 서버를 읽지 않음)
- 바코드: zxing-wasm, 사진 글자 읽기: tesseract.js. 파일(약 3MB)은 jsDelivr에서(안 되면 Storage) 한 번 받아 폰에 저장(`src/lib/ocrFiles.js`)
- 서버: Firebase(프로젝트 `nanacoupon`). Auth 구글 로그인, Firestore(서울, 쿠폰 정보), Storage(US-WEST1, 사진), 만료 알림용 Cloud Functions와 웹 푸시(FCM)
- 호스팅: Firebase Hosting, 배포는 GitHub Actions
- 테스트: vitest(`test/`)

## 권한과 접근

- 로그인한 구글 계정이 Firestore `config/allowlist` 문서의 `emails` 배열에 있어야 써요. 이 문서는 콘솔에서만 고쳐요(앱은 읽기·쓰기 불가).
- 앱 관리자는 같은 문서의 `admins` 배열에 이메일이 있는 계정이에요(`emails`에도 있어야 해요). 규칙은 `firestore.rules`의 `isAdmin()`이에요. 관리자 전용 기능이 서버를 쓰면 꼭 이 함수로 막고, 화면에서 숨기기만 하지 않아요. 앱에서 관리자 항목은 설정 맨 아래 '앱 관리자' 화면(`src/main.js`의 `ADMIN_TABS`, `adminHtml()`)에 탭으로 넣고, 보일지는 `state.admin`(30일 기억, `src/lib/admin.js`)으로 정해요. 관리자도 다른 사람의 쿠폰은 못 봐요.
- 관리자 이메일은 코드, 규칙, 문서, 테스트, 커밋, PR에 적지 않아요(공개 저장소).
- 사용자 데이터는 `users/{uid}/…` 아래에만 있고 본인 uid만 읽고 써요. 규칙은 `firestore.rules`, `storage.rules`.
- 서비스 계정 Secret(`FIREBASE_SERVICE_ACCOUNT`)이 있어서 main에 합치면 규칙·색인·`functions/`·Hosting이 Actions로 배포돼요. 새 구글 API가 필요한 기능을 넣으면 사용자가 구글 클라우드에서 그 API를 켜야 해요(배포 계정에는 켜는 권한이 없어요).
- Firebase 웹 설정 값은 공개 값이라 `src/lib/firebase.js`에 있어요. 비밀 키는 코드에 넣지 않아요.
- 쿠폰 캡처 이미지 같은 개인 이미지는 공개 저장소에 올리지 않아요.

## Firebase 구조

- `config/allowlist`: 허용 이메일 목록 `emails`, 앱 관리자 이메일 목록 `admins`(둘 다 배열, 콘솔에서만 수정)
- `admin/check`: 만들지 않는 문서. 읽기가 허락되면 관리자라는 뜻
- `admin/usage`(지금 사용량), `admin/usageHistory`(지난 기록이 있는 날짜), `admin/usage/history/{날짜}`(그날 끝 값, 400일 보관), `admin/billing`(청구 금액, 13달): 서버 함수만 쓰고 관리자만 읽음. 날짜는 미국 서부 기준
- `releaseNotes/edits`: 앱 관리자가 앱에서 고친 업데이트 노트(`items`에 버전별로). 허용된 계정이 읽고 관리자만 써요
- `shopRules/edits`: 앱 관리자가 앱에서 고친 분류 기준(`items`에 기준별로, `src/lib/shopRules.js`). 허용된 계정이 읽고 관리자만 써요. 배포할 때 `scripts/fetch-shop-rules.mjs`가 읽어 앱 파일 `src/shop-rules.json`에 담아요(저장소의 파일은 늘 비워 둬요). 고친 기준을 모든 폰에 보내려면 버전을 올려 배포해요
- `users/{uid}/coupons/{couponId}`: 쿠폰 정보. 마지막 변경(`updatedAt`)이 이기는 방식. `syncedAt`은 서버가 받은 시각이고, 평소에는 올리기만 하고, 읽을 때는 이 값으로 바뀐 것만 찾아요(`src/lib/syncRunner.js`). 쿠폰 문서를 쓰는 코드는 `syncedAt`을 꼭 서버 시각으로 같이 써요
- `users/{uid}/meta/tidy`: 이 시각(`removedUpTo`)까지의 삭제 기록은 서버에서 정리했다는 표시(`src/lib/tombstones.js`)
- `users/{uid}/meta/bundle`: 쿠폰 정보 전체를 압축한 백업 묶음(`src/lib/bundle.js`). 30일 점검 때 새로 만들어요. 삭제 기록을 지우는 코드는 묶음을 먼저 새로 만들어야 해요
- `erased/{uid}`: '모두 지우기'를 한 시각(`at`). 다른 폰이 서버에 올리기 전에 읽고, 자기가 기억한 값(`eraseSeen`)과 다르면 폰을 비우고 로그아웃해요. 서버에 올리는 코드를 새로 만들면 먼저 `leaveIfErased`를 거치게 해요
- Storage `users/{uid}/images/{imageId}`, `users/{uid}/thumbs/{imageId}`(상품 그림을 다시 고르면 `{imageId}.r번호`): 쿠폰 사진. 버킷 CORS에 앱 주소가 있어야 앱이 받을 수 있어요([결정사항](docs/결정사항.md))
- Storage `public/ocr/{해시}/{파일}`: 글자 읽기 파일의 예비(jsDelivr가 안 될 때만 받음). 누구나 받을 수 있는 공개 폴더라 개인 파일을 두지 않아요. 목록은 `scripts/ocr-files.mjs`에 있고 배포 때 `scripts/upload-ocr.mjs`가 없는 것만 올려요. 라이브러리 버전을 올리면 주소가 저절로 바뀌고, 폰은 바뀐 파일만 다시 받아요
- `users/{uid}/imgdata/…`: v0.8까지 쓰던 사진 조각. 쓰지 않아요. 앱이 모든 사진이 Storage에 있는 것을 확인한 뒤 계정마다 한 번 비워요(`src/lib/photoStore.js`의 `sweepOldPhotos`)
- `users/{uid}/devices/{token}`: 기기별 푸시 토큰, 알림 시각(`hour` 기기 시각, `kstHour` 서울 시각), 임박 기준
- Cloud Functions `functions/`: 매시 정각 `expiryPush`가 만료 임박·당일 쿠폰을 푸시하고(규칙은 `functions/notify.js`), 이어서 사용량(`usage-core.js`)과 하루 한 번 청구 금액(`billing-core.js`)을 모음. 예약은 이것 하나만 둠(무료 3개)

## 유통기한 앱과 똑같이 두는 코드

사용량 화면은 유통기한 앱(`lksgood/yamung-expiry-alert`, 읽기만 하고 고치지 않아요)의 "사용량" 탭과 기능과 동작을 똑같이 둬요. 그래야 한쪽을 바꿀 때 다른 쪽도 똑같이 바꿔요(2026-12-22 사용자 결정). 항목 id, 함수 이름, 문구도 맞춰요.

| 이 앱 | 유통기한 앱 | 다른 점 |
| --- | --- | --- |
| `functions/usage-core.js`, `functions/billing-core.js` | 같은 이름 | 프로젝트와 버킷 이름, 주석만 |
| `src/lib/usage.js`, `src/lib/billing.js` | `src/lib/usage.ts`, `billing.ts` | 타입과 React 부분을 뺌. 서버 읽기는 `src/lib/firebase.js` |
| `src/lib/usagePanel.js` | `src/components/UsagePanel.tsx` | React 대신 문자열로 그림 |
| `test/usageCore.test.js`, `test/billingCore.test.js` | `tests/*-core.test.mjs` | 에뮬레이터 대신 `test/memDb.js` |

결제 계정 번호가 든 결제 내보내기 표 이름은 코드, 문서, 테스트에 적지 않아요. 서버가 BigQuery에서 스스로 찾아요.

## 빌드·배포 규칙

- 명령: `npm ci`, `npm test`, `npm run build`
- 문서(`docs/` 폴더, `.md` 파일)만 바꿀 때는 PR 없이 main에 바로 올려요. 테스트와 배포는 돌지 않아요(2026-12-23 사용자 결정). 다른 파일이 하나라도 섞이면 아래 규칙을 따르고, `release-notes.json`은 앱에 들어가는 파일이라 문서가 아니에요.
- 문서는 될 수 있으면 다음 앱 수정에 묶어서 올려요.
- `docs/변경기록.md`는 `test/releaseNotes.test.js`가 읽어요. 이 파일만 고칠 때는 버전 제목(`## vX.Y.Z (`)을 지우거나 바꾸지 않았는지 `npm test`로 확인하고 올려요.
- 앱을 바꾸는 작업은 작업 하나에 PR 하나. PR을 만들기 전에 `npm test`와 `npm run build`를 통과시켜요.
- 통과하면 main에 squash 병합해요. 문서만 바뀐 것이 아니면 main에 병합할 때 GitHub Actions(`.github/workflows/deploy.yml`)가 테스트·빌드 후 Firebase Hosting에 배포해요. 배포 성공을 Actions 결과로 확인해요.
- 앱을 바꾸는 작업은 `package.json` 버전(v0.x.y)을 올리고 `release-notes.json` 맨 위에 항목을 추가해요(둘이 맞는지 `test/releaseNotes.test.js`가 확인해요).
- 업데이트 노트는 항상 짧게 써요(2026-12-22 사용자 결정). 앱 쓰는 사람이 한눈에 보는 글이에요.
  - 제목은 20자, 항목은 3개, 한 항목은 35자까지예요(테스트가 확인해요). 한두 줄이면 더 좋아요.
  - 화면에서 느끼는 변화만 써요. 원인, 구현 방식, 숫자 조건, 시험 내용은 빼요.
  - 앱 관리자가 앱에서 고치거나 지운 버전은 json을 바꿔도 앱에 그대로 남아요. 사용자가 덮어쓰라고 할 때만 그 버전에 `"overwrite": "날짜"`를 넣어요. 같은 표시로는 한 번만 덮어써요(`src/lib/noteEdits.js`).
  - 자세한 내용은 같은 PR에서 `docs/변경기록.md` 맨 위에 그 버전으로 적어요.
- 모든 작업이 끝나면 이 문서들을 같이 갱신해요: 변경기록(자세한 변경 내용), 작업현황(끝난 일·남은 일), 기획서 맨 위(만든 것·정한 것·확인할 것), 결정사항(새 결정과 이유). 같은 내용을 여러 문서에 쓰지 말고 기준 문서를 링크해요.
- 글은 한국어 해요체로 써요.
