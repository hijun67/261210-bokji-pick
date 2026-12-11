# 로그인·자정 리셋·1시간 이용권·뉴스픽 입장 게이트 (v1.2.0, 2026-12-12)

`https://bokji-pick.pages.dev`에 회원가입·로그인(구글·카카오·일반), 한국 시간 자정(24:00) 리셋,
1시간 이용권, 뉴스픽 파트너스(`pn=661`) 기사 읽고 입장하는 게이트를 붙인 기록입니다. 비밀값은 이 문서에 적지 않습니다.

## 1. 로그인

| 방식 | 경로 | 비고 |
| --- | --- | --- |
| 구글 | `GET /api/auth/google` → `GET /api/auth/google/callback` | 기존 프로덕션 게시 앱(`eventpick-oauth-test`)의 OAuth 클라이언트에 복지픽 콜백 URI를 추가해 재사용 |
| 카카오 | `GET /api/auth/kakao` → `GET /api/auth/kakao/callback` | 카카오 디벨로퍼스 앱 `1663416`(뉴스픽 스튜디오) REST API 키에 복지픽 리다이렉트 URI 추가 |
| 일반 | `POST /api/auth/signup` · `POST /api/auth/login` | 이메일 + 비밀번호(PBKDF2-SHA256, 계정별 솔트) |

- 상단 헤더에 `로그인`·`회원가입` 버튼, 모달에 `구글로 시작하기`·`카카오로 시작하기` + 이메일 폼.
- 네이버 로그인은 넣지 않았습니다(`/api/auth/providers` → `naver:false`).
- 소셜 계정은 `social:<provider>:<sub>` → 회원 id 로 저장해 다시 로그인해도 같은 회원입니다.
  같은 이메일의 기존 회원이 있으면 그 회원에 소셜 로그인을 연결합니다.
- 저장소는 `bokji-pick-kv` KV(`BOKJI_KV`): `user:<이메일>`, `uid:<id>`, `social:*`, `sess:*`, `state:<id>`, `partner:news:v1`.

## 2. 자정 리셋 + 1시간 이용권 (`functions/api/_lib.js`)

- `nextMidnightKst(now)` — 다음 24:00 KST(epoch ms).
- 세션 만료 `sessionExpiry(now) = min(now + 1시간, 다음 자정)`.
- 이용권 만료 `ticketExpiry(now, sessionExpiresAt) = min(now + 1시간, 다음 자정, 세션 만료)`.
- 세션은 KV `sess:<sha256(토큰)>` 레코드에 `{uid, provider, createdAt, expiresAt, gateAt, ticketIssuedAt, ticketExpiresAt}`로 저장하고,
  읽을 때마다 `expiresAt`을 확인해 지나면 키를 지우고 `null`(비로그인)을 돌려줍니다. 쿠키 `bp_session`의 `Max-Age`도 남은 초와 같습니다.
- KST 날짜가 바뀌면(자정) 이전 세션·이용권은 자동으로 끊깁니다. 24시 직전에 로그인하면 이용 시간이 그만큼 짧습니다.
- 화면 표시: 헤더 `⏱ 59분 58초 · 24:00 리셋` 배지(1초마다 갱신), 혜택함 안 `1시간 이용권 사용 중 — 남은 시간 … · 매일 24:00(자정)에 초기화` 배너.
- 만료되면 헤더가 `🎫 이용권 받기`로 바뀌고, 뉴스픽 기사를 다시 읽고(또는 다시 로그인해) 이용권을 재발급받습니다.

## 3. 뉴스픽 파트너스 입장 게이트

- `POST /api/auth/gate` — 로그인 세션 필요(없으면 401). 성공 시 이용권 발급/재발급.
- `GET /api/auth/gate` — 상태만 조회(부작용 없음).
- `GET /api/auth/me` — `{user, gatePassed, ticket:{active, issuedAt, expiresAt, remainingMs, resetAt, resetDate, sessionExpiresAt}}`.
- 로그인 직후 내 혜택함을 열면 `#gate-view`가 먼저 보입니다. 기사 1건(`/api/partner/news?limit=1`)의 제목·썸네일·`제휴 · 뉴스픽` 고지와
  `기사 읽고 1시간 이용권 받기` 버튼이 있고, 누르면 기사가 **새 탭**으로 열리고(`pn=661`) 이용권이 발급되며 혜택함이 열립니다.
- 기사 목록을 못 불러오면 `바로 입장하고 1시간 이용권 받기`로 바뀌어 막다른 길이 없습니다.
- 로그인하지 않은 방문자의 목록 탐색과 브라우저 저장(localStorage) 혜택함은 그대로입니다. 게이트는 회원 이용권에만 적용됩니다.

## 4. 메인 피드 뉴스픽 카드

- 목록 위 `지금 많이 보는 이슈` 영역(`#partner-strip`)에 기사 3건. 카드마다 `제휴 · 뉴스픽` 표기, `rel="noopener sponsored"`, 새 탭.
- 아래에 “이 영역은 뉴스픽 파트너스 제휴 링크입니다. 기사를 클릭하면 복지픽에 수익이 발생할 수 있으며, 기사 내용은 복지픽과 무관합니다.” 고지.
- `functions/api/partner/news.js` — `m.newspic.kr` 목록 HTML 파서(이벤트픽과 같은 파서의 복지픽 사본), `pn`은 항상 `661`로 덮어씀,
  KV 마지막 성공본 10분 캐시, 실패 시 마지막 성공본.

## 5. 설정 (대시보드·콘솔)

- Google Cloud `eventpick-oauth-test` → OAuth 클라이언트 `EventPick OAuth Test Web` 승인된 리디렉션 URI에
  `https://bokji-pick.pages.dev/api/auth/google/callback` 추가(기존 이벤트픽 URI 유지).
  ※ 동의 화면 앱 이름은 프로젝트 공통이라 `이벤트픽`으로 표시됩니다(별도 프로젝트를 만들지 않는 한 바꿀 수 없음).
- 카카오 디벨로퍼스 앱 `1663416` → 플랫폼 키(REST API 키) → 카카오 로그인 리다이렉트 URI에
  `https://bokji-pick.pages.dev/api/auth/kakao/callback` 추가(기존 뉴스픽·ACS·이벤트픽 URI 유지). 클라이언트 시크릿은 기존 값 그대로 사용.
- Cloudflare Pages `bokji-pick` 프로덕션 환경변수: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`(secret), `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET`(secret).
  KV `BOKJI_KV`(id `ca0aa49a2286446ab240e5be4cef80aa`)는 그대로.

## 6. 테스트

```bash
node scripts/build.mjs && node --test test/*.test.mjs
```

- `test/auth-ticket.test.mjs` — KST 자정 계산(23:59/00:00 경계), `min(1시간, 자정)` 상한, 자정 경과 후 세션 무효,
  로그인 → 게이트 미통과 → 게이트 통과 → 이용권 발급 → 재발급, 미로그인 401, 위조 쿠키 401, 로그아웃 후 세션 삭제,
  `providers`(google/kakao true, naver false), OAuth 시작(키 없음 302 안내·키 있음 제공자 화면+state), state 불일치 거부,
  구글 콜백(모킹) 회원 생성·재로그인 동일 회원, 파트너 링크 `pn=661` 강제·중복 제거.
- `test/html.test.mjs` — 헤더 로그인/회원가입, 소셜 버튼(네이버 없음), 게이트 마크업, 제휴 고지, 파트너 카드, 개인정보처리방침 문구.

## 7. 배포·실측 검증 (2026-12-12 07:1x~07:3x KST)

- 커밋 `d6f8a6b`(v1.2.0) → GitHub push → Pages 자동 빌드 `94207df0` 성공. 모바일 토스트 위치 수정 커밋 → `d027b8a9` 성공.
- 라이브 `https://bokji-pick.pages.dev`
  - `GET /api/auth/providers` → `{"ok":true,"providers":{"google":true,"kakao":true,"naver":false}}`
  - `GET /api/auth/google` → 302 `accounts.google.com/o/oauth2/v2/auth`, `redirect_uri=https://bokji-pick.pages.dev/api/auth/google/callback`
  - `GET /api/auth/kakao` → 302 `kauth.kakao.com/oauth/authorize`, `redirect_uri=https://bokji-pick.pages.dev/api/auth/kakao/callback`
  - `POST /api/auth/gate`(세션 없음) → 401, `GET /api/partner/news?limit=2` → 기사 2건 모두 `pn=661`
  - 일반 회원가입 → 게이트 표시 → 기사 새 탭(`m.newspic.kr/view.html?...&pn=661`) → 이용권 발급 → 헤더 `⏱ 59분 59초 · 24:00 리셋`, 배너 `1시간 이용권 사용 중 — 남은 시간 … · 매일 24:00(자정)에 초기화`, 새로고침 뒤에도 유지
  - 실제 구글 로그인(`hijun671@gmail.com`) → 회원가입 처리 → 게이트 → 기사 → 이용권(`59분 41초`) → 로그아웃
  - 실제 카카오 로그인(카카오 계정 `한일`) → 회원가입 처리 → 게이트 → 기사 → 이용권(`59분 47초`)
  - 기존 기능: 공식 자료 **592건**, `청년월세` 검색 8건, 상세 모달 7개 섹션, 비회원 찜→내 혜택함 1건, 대분류(주거·자산) 73건 정상
  - 콘솔·페이지 오류 0건
- 캡처: `exports/bokji-pick/evidence-1212/` (d1~d11, m1~m7)
- 임시 Cloudflare API 토큰 2개(Pages 편집 / Workers KV 편집)는 작업 뒤 삭제하고 `Invalid API Token`(401) 확인. Instinct 토큰 2개는 건드리지 않음.
- KV 정리: QA 테스트 계정 4건(`qa1212-*`·`qa1212b-*`·`qaexp-*`)과 해당 `uid:` 키 삭제. 남은 회원은 구글(`user:hijun671@gmail.com`)·카카오(`user:sns-kakao-5210789694@bokji-pick.local`) 2명.

## 8. 남은 것 / 확인 못 한 것

- 구글 동의 화면 앱 이름이 `이벤트픽`으로 표시됩니다(프로젝트 공통 브랜딩). 복지픽용으로 보이게 하려면 별도 GCP 프로젝트를 만들어야 합니다.
- 1시간 경과 후 실제 자동 로그아웃은 시간이 지나야 확인할 수 있습니다. 서버 쪽은 만료 검사·쿠키 `Max-Age`를 단위 테스트로, 화면 쪽은 만료 시 타이머가 알림·재로그인 상태로 바꾸는 경로를 확인했습니다.
- 카카오 계정은 이메일 동의항목이 없어 내부 키(`sns-kakao-…@bokji-pick.local`)로 저장되고 화면에는 이메일이 비어 보입니다.
