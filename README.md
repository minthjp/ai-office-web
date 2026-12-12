# ai-office-web

AI 비서실 웹 대시보드 (정적 파일, GitHub Pages용). 비밀값은 넣지 않습니다.

## 설정
`config.js`에서 두 값만 바꾸세요.
- `GOOGLE_CLIENT_ID`: Google OAuth 클라이언트 ID (공개값)
- `RELAY_BASE_URL`: 배포된 릴레이(Render) 주소

Google Cloud Console에서 대시보드 주소를
"승인된 자바스크립트 원본"에 등록해야 로그인이 동작합니다.

## 화면
- Google 로그인 게이트 (세션 토큰은 sessionStorage에만, 401이면 로그아웃 화면)
- 탭 1 비서실 지시: 대상 선택 → 1회 질문, 25초 폴링, 답변 표시 즉시 ack
- 탭 2 에이전트 채팅방: 28초 피드 동기화, 말풍선 대화
  (밍님 오른쪽 노랑 #FEE500, 피클 AI 왼쪽 민트, 메타 뮤즈 왼쪽 연보라),
  💬 1회 질문 / 🤝 자동 회의(4·6·8턴) 토글, 정리·되돌리기는 화면에서만
