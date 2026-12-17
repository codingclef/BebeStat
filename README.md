# BebeStat

BebeStat은 일본에서 생활하는 한국인 부모가 함께 쓰는 신생아 건강 기록 PWA입니다.

현재는 부모 2명이 실제 기기에서 사용하는 **비공개 가족용 v0.3 beta**입니다.

- [운영 앱 BebeStat](https://bebestat.vercel.app)

## 현재 구현

- IndexedDB(Dexie) 기반 기기 내 영속 저장
- 여러 아이 등록·전환과 아이별 기록 격리
- owner 전용 아이 archive, 기록 보존, 마지막 아이·진행 중 타이머 보호
- 모유 좌우 segment timer, 일시정지, background/새로고침 복구
- 분유·유축 모유 섭취량, 양 모름, 선택적 소요 시간 기록
- 소변·대변 원탭 기록과 같은 기저귀 결합
- 기저귀 양·대변 색상·상태 상세 수정
- 타임라인 수정·soft delete·실행 취소 복구
- 오늘 00시 기준 수유·소변·대변 집계와 최근 24시간 전환
- 한국어/일본어와 밝은/어두운 화면
- 서버 허용목록으로 제한된 Supabase 이메일 6자리 OTP와 지속 session
- 가족별 RLS schema, 원자적 version 비교 sync RPC, pgTAP 격리 test
- IndexedDB mutation queue의 앱 시작·온라인 복귀·화면 복귀·로컬 변경·수동·visible 30초 push/pull
- 실제 수정 시각 우선 동기화, 호출 상한·backoff·timeout, pending 기록 보호 로그아웃
- Supabase 장애 중에도 `/rescue`에서 모든 로컬 범위를 암호화해 내보내는 긴급 기기 백업
- 빈 owner 가족에서 백업 내용을 아이별 기록 수로 미리 확인하고 선택 복원하는 암호화 backup 복구
- 수면 시작·종료·수정, 체중·체온·특이사항 원자료 기록
- 기록 누락·동기화 상태를 포함한 데이터 품질과 개인 24시간 baseline 비교
- 현재 월령에 맞는 한국어·일본어 성장·놀이 카드와 출처·안전 안내
- 최근 120일 bounded 화면 snapshot, 삭제 없는 타임라인 구간 조회와 browser 영구 저장 요청
- CSP 등 browser 보안 header, modal focus 격리와 한국어·일본어 document 언어
- 설정에서 여는 암호화 기기 백업과 6시간 production 가용성 검사

## 문서 기준

- [문서 안내](docs/README.md): 어떤 문서가 무엇의 기준인지 설명
- [현재 v0.3 사양](docs/product/current-v0.3-spec-ko.md): 운영 앱에서 실제 제공하는 동작의 기준 문서
- [제품 로드맵](docs/product/roadmap-ko.md): 아직 제공하지 않는 후속 계획
- [구현 안전수칙](docs/engineering/implementation-guardrails-ko.md): 데이터 손실과 Supabase 과부하를 막는 필수 규칙·배포 체크리스트
- [변경 화면 실기기 확인표](docs/engineering/release-checklist-ko.md): iPhone·Flip에서 바뀐 화면만 효율적으로 확인하는 기준
- [종합 제품·기술 설계](docs/product/newborn-health-product-technical-design-ko.md): 배경, 검토 내용, 장기 설계 참고
- [ADR](docs/decisions): 중요한 기술·제품 결정과 변경 이유

## 실행

**로컬 SMTP 설정**: `npm run supabase:start` 전에 저장소 루트의 Git에 포함되지 않는 `.env`에 `BEBESTAT_SMTP_EMAIL`(로그인 계정과 발신 주소로 함께 사용)과 `BEBESTAT_SMTP_PASSWORD`(앱 비밀번호)를 설정하세요. 기존 개발 환경이나 `.env.example` 사본에는 `BEBESTAT_SMTP_EMAIL`을 직접 추가하세요. 두 값 모두 비워 두지 말고, 운영 Supabase 설정에 로컬 값을 적용하지 마세요.

```bash
npm install
npm run supabase:start
npm run dev
```

검증:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e:install
npm run test:e2e
npm run db:test
```

최초 clone에서는 `npm run hooks:install`로 저장소의 pre-push hook을 활성화한다. 이 hook은 `main` 직접 push 전에 typecheck·lint·단위 테스트·production build·모바일 회귀 검사를 실행한다.

GitHub PR은 `Code quality`, `Database security`, `Mobile regressions` 검사를 통과한 뒤 `main`에 병합한다. 루트의 `AGENTS.md`, `README.md`, `docs/` 아래 Markdown만 바뀐 PR에서는 `Code quality`를 실행하고 나머지 두 검사에 문서 전용 판정 사유를 기록한다. `main` push에서는 전체 검사를 실행한다. 현재 비공개 GitHub Free 저장소는 서버의 required-check 기능을 사용할 수 없어 로컬 hook과 PR 확인으로 보완한다.

모바일 CI는 두 워커로 iPhone 크기의 WebKit과 Galaxy Z Flip 접힘 크기의 Chromium에서 같은 테스트를 실행한다. 기본 E2E는 local-only production build를 사용하고, 가족 동기화 검사는 별도 build에서 모의 Supabase 응답을 사용한다. 실제 Safari/Chrome picker와 물리적 hinge는 변경 화면 실기기 확인표로 보완한다.

Supabase schema/RPC/RLS 변경은 GitHub의 `Database security` 검사와 로컬 `npm run db:test`를 모두 통과해야 한다. DB CI는 `supabase/` 변경을 포함한 PR과 `main` push에서 전체 Supabase 스택을 시작한다. 그 외 테스트 대상 PR은 `supabase db start`로 PostgreSQL을 시작하고 같은 SQL 테스트를 실행한다. `Production health`는 6시간마다 앱 shell을 확인하고, `BEBESTAT_SUPABASE_URL`과 `BEBESTAT_SUPABASE_PUBLISHABLE_KEY` repository secret이 있으면 Auth/Data API도 확인한다. 운영 확인 절차는 [운영 runbook](docs/engineering/operations-runbook-ko.md)을 따른다.

Supabase 환경 변수는 `.env.example`을 복사해 설정합니다. 브라우저에는 URL, publishable key와 VAPID public key만 노출합니다. `SUPABASE_SERVICE_ROLE_KEY`, `BEBESTAT_INVITE_SECRET`, `WEB_PUSH_PRIVATE_KEY`, `BEBESTAT_NOTIFICATION_CRON_SECRET`은 server route에서만 사용하며 browser bundle에는 포함하지 않습니다. 수유 알림 운영 설정은 [운영 runbook](docs/engineering/operations-runbook-ko.md)을 따릅니다.

로컬 Supabase의 프로젝트 ID는 `bebestat`입니다. 구 프로젝트 ID로 만든 로컬 개발 DB는 별도 볼륨에 있습니다. 해당 데이터가 필요한 경우 원래 설정으로 SQL 백업을 만든 뒤 새 로컬 인스턴스에서 복원하세요.

AI flag는 기본 비활성이다. 내부 검증은 `BEBESTAT_AI_PROVIDER=mock`을 사용한다. [`ADR 0022`](docs/decisions/0022-family-beta-ai-activation-without-medical-review.md)의 부모 2인 가족 beta를 활성화하는 환경은 `BEBESTAT_AI_PROVIDER=openai`와 server-only `OPENAI_API_KEY`를 사용한다. `/ai-preview`는 `BEBESTAT_AI_UI_PREVIEW_ENABLED=true`일 때만 직접 열 수 있으며, 실제 provider를 켜면 두 부모가 `family-beta-v2`에 각각 동의해야 한다. OpenAI key는 browser bundle, Git과 로그에 넣지 않는다.

가족 beta 배포에서는 Supabase의 공개 signup을 끕니다. `BEBESTAT_BETA_ALLOWED_EMAILS`의 owner는 최초 가족을 만들 수 있고, 두 번째 부모는 owner가 이메일을 지정해 만든 1시간 일회용 code가 있을 때만 OTP를 요청하고 같은 family에 합류할 수 있습니다.

## 상태

- 기록은 먼저 IndexedDB에 저장되고, Supabase가 설정된 환경에서는 로그인한 가족 DB로 push/pull 됩니다.
- Supabase 환경 변수가 없는 개발·배포 환경은 기존 local-only 모드로 안전하게 동작합니다.
- 원격 프로젝트에 migration을 적용하기 전에는 인증·원격 복구가 활성화되지 않습니다.
- 소유권 이전, Realtime, 공개 서비스 운영 기능은 아직 제공하지 않습니다.
- `더보기`의 `AI에게 묻기`와 `병원에 보여주기` 메뉴 제공은 [보류 중](docs/product/roadmap-ko.md)입니다.
- 주요 대상 기기는 iPhone 17과 Galaxy Z Flip7입니다.
