# 이 저장소에서 일하는 AI 도구(Codex 등)에게

- 게임: 「틱탁! 시계탑」 — 가족용 카메라·폰 시계 보기 학습 웹게임. 팔을 시곗바늘처럼 뻗어 시간을 맞춤. 정적 사이트(빌드 도구 없음), Vercel 배포
- 커밋 이메일은 꼭 `165270616+yagungom@users.noreply.github.com`, 이름은 `yagungom` (회사 이메일 금지)
- 설명·커밋 메시지·문서는 한국어, 쉬운 말
- 그림 작업을 맡으면 `docs/PROMPTS.md` 의 목록·경로대로 그림 파일(`assets/`)만 추가하고 코드·문서는 고치지 않는다 (작업 순서는 `docs/CODEX.md`)
- 보안 규칙: 외부 CDN·외부 스크립트 금지(CSP `script-src 'self'`), 인라인 스크립트·스타일 금지, 카메라 영상 저장·전송 금지
- 그림·캐릭터는 실제 만화·게임·드라마 캐릭터를 닮지 않게, 글자·로고 없이, 적십자 표장 금지
- 층간소음: 점프·제자리 뛰기처럼 쿵쿵 울리는 동작을 게임 조작으로 쓰지 않는다
- 기기 저장(localStorage) 이름은 `tiktak.` 으로 시작한다 (포털 앱에서 다른 게임과 안 겹치게)
- **목소리 작업**(TTS AI로 mp3 만들기)은 포털 저장소 yagungom/appagames 의 `docs/VOICE.md` 를 따른다: `assets/voice/` 의 mp3·index.json 과 대사표(`docs/voice-lines.json`, `docs/VOICE-LINES.md`)만 넣고 코드는 고치지 않는다. API 키는 커밋하지 않는다
