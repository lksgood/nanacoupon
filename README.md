# 나나쿠폰

가족용 기프티콘 보관 PWA. iPhone 홈 화면 앱 기준이에요.

- 주소: https://nanacoupon.web.app
- 호스팅: Firebase Hosting (`main`에 합치면 Actions가 빌드·배포). 옛 주소(GitHub Pages)에는 이사 안내만 띄워요
- 서버: Firebase (Auth 구글 로그인, Firestore, Storage). 가족 이메일 허용 목록으로 제한
- 쿠폰은 먼저 기기(IndexedDB)에 저장하고, 로그인하면 자동 동기화
- 바코드는 zxing-wasm으로 읽어요

## 개발

```
npm ci
npm run dev      # 로컬 실행 (Firebase 값이 없으면 로그인 없이 이 기기에만 저장)
npm test
npm run build
```

Firebase 웹 앱 설정은 `src/lib/firebase.js`에 기본값이 들어 있어요(공개 값). 바꾸려면 저장소 Variables `VITE_FIREBASE_*`로 덮어써요(`.env.example` 참고).
쿠폰 캡처 같은 개인 이미지는 이 저장소에 올리지 않아요.

## 서버 설정(한 번만)

1. Firestore에 `config/allowlist` 문서를 만들고 `emails`(배열)에 허용할 구글 이메일을 넣어요.
2. `firestore.rules`, `storage.rules`를 배포해요(콘솔에 붙여 넣거나 `FIREBASE_SERVICE_ACCOUNT` Secret을 넣으면 Actions가 배포).

## 만료 알림(웹 푸시) 켜는 법

앱 코드는 들어 있어요. 아래 두 가지가 준비돼야 실제로 알림이 와요.

1. Firebase 콘솔 > 프로젝트 설정 > 클라우드 메시징 > 웹 푸시 인증서에서 키 쌍을 만들고, 공개 키를 GitHub 저장소 Variables에 `VITE_FIREBASE_VAPID_KEY`로 넣어요(공개 값이에요).
2. 서버 함수(`functions/`)를 배포해요. 저장소 Secret `FIREBASE_SERVICE_ACCOUNT`가 있으면 main에 합칠 때 자동 배포되고, 없으면 `firebase deploy --only functions`를 직접 실행해요. 함수는 Blaze 요금제가 필요해요.

알림은 `functions/notify.js`의 규칙(만료 N일 전과 당일, 기기별 시각)으로 매시 정각에 확인해서 보내요.
