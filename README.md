# BebeStat

BebeStat은 일본에서 생활하는 한국인 부모를 위한 가족용 육아 기록 앱입니다. 수유, 기저귀, 수면 같은 일상 기록을 먼저 사용 중인 기기에 저장합니다. 가족 동기화를 설정한 경우에는 허용된 계정으로 로그인해 같은 가족의 기록을 함께 볼 수 있어요.

- [BebeStat 열기](https://bebestat.vercel.app)
- 한국어와 일본어를 지원하며, 지원하는 브라우저에서 홈 화면에 추가할 수 있습니다.

## 기록하고, 함께 보고, 백업하기

1. **기기에서 먼저 기록합니다.** 수유 타이머, 젖병 수유량, 기저귀, 수면 등을 남기고 타임라인에서 확인합니다.
2. **원하면 가족과 동기화합니다.** 가족 동기화가 설정된 환경에서는 허용된 이메일로 로그인해 가족의 기록을 함께 봅니다.
3. **기록을 암호화해 백업합니다.** 더보기에서 비밀번호를 정해 기기의 기록을 파일로 저장할 수 있습니다. 가족 소유자만 기록이 없는 새 가족에서 백업 내용을 미리 확인한 뒤 복원할 수 있습니다.

## 처음 실행하기

### 이 기기에서만 써 보기

Node.js 22와 npm을 준비합니다. Supabase 환경 변수를 설정하지 않으면 가족 계정이나 메일 설정 없이 기기 내 기록을 써 볼 수 있습니다.

```bash
npm ci
npm run dev
```

[localhost:3000](http://localhost:3000)을 열고 테스트용 아이를 등록하세요. 이 모드의 기록은 다른 브라우저나 기기로 동기화되지 않습니다.

### 가족 동기화까지 확인하기

1. 개발용 로컬 Supabase를 실행할 수 있도록 Supabase CLI와 Docker를 준비합니다. 저장소의 [환경 변수 예제](.env.example)를 참고하세요.
2. 로컬 스택에서 이메일 인증번호를 받아보려면, Git에 올리지 않는 루트 `.env`에 테스트용 발신 계정 `BEBESTAT_SMTP_EMAIL`과 앱 비밀번호 `BEBESTAT_SMTP_PASSWORD`를 넣으세요. 현재 로컬 SMTP 설정에서는 이메일 주소가 로그인과 발신에 함께 쓰입니다. 운영 Supabase에는 이 값을 적용하지 않습니다.
3. `npm run supabase:start`로 로컬 스택을 실행합니다. `.env.local`에 로컬 스택의 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`와 테스트용 허용 계정 `BEBESTAT_BETA_ALLOWED_EMAILS`를 설정합니다. 가족 초대까지 테스트한다면 개발용 `BEBESTAT_INVITE_SECRET`도 설정합니다. 서버용 키와 비밀번호는 Git에 넣지 마세요.
4. `npm run dev`를 다시 실행하고, 허용된 테스트 이메일로 로그인합니다. 접속 설정과 운영 절차의 상세 내용은 [운영 안내](docs/engineering/operations-runbook-ko.md)를 참고하세요.

## 문서

- [문서 안내](docs/README.md)와 [현재 앱 사양](docs/product/current-v0.3-spec-ko.md)
- [변경 이력 및 앱 릴리스 노트](lib/release-notes.ts)
- [변경 화면 실기기 확인표](docs/engineering/release-checklist-ko.md)

기본 검증은 `npm run typecheck`, `npm run lint`, `npm test`로 실행합니다.
