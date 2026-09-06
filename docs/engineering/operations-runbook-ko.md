# HARUWA 가족 beta 운영 runbook

> 대상: v0.3 가족 2인 production
> 갱신일: 2026-09-06

## 평상시

- GitHub `Production health`가 6시간마다 앱 shell을 확인한다.
- repository secret `HARUWA_SUPABASE_URL`, `HARUWA_SUPABASE_PUBLISHABLE_KEY`를 설정하면 같은 workflow가 Auth와 Data API도 확인한다.
- workflow 실패 알림에는 건강정보·이메일·record payload를 넣지 않는다.
- Supabase schema/RPC/RLS 변경은 local `npm run db:test`와 GitHub `Database security`가 모두 성공한 뒤 production에 적용한다.
- 동기화 코드를 바꾼 배포만 Supabase dashboard의 API 요청량, DB CPU, 5xx를 배포 직후 수동 확인한다. 가족 beta에서 별도 유료 관측 stack은 운영하지 않는다.

## AI 비용 알림

- AI production 활성화 전 repository secret `HARUWA_SUPABASE_SERVICE_ROLE_KEY`를 설정하고 `AI cost alerts` workflow를 수동 실행해 성공을 확인한다.
- workflow는 6시간마다 현재 UTC 월의 `ai_cost_alerts` 표식만 읽고 5달러·10달러별 GitHub issue를 한 번 생성한다. issue에는 prompt·응답·아이·가족 정보를 넣지 않는다.
- 5달러 알림은 사용량 추세와 중복 호출을 확인하고, 10달러 알림은 신규 AI turn 중단 여부를 검토한다. 15달러 application kill과 OpenAI 전용 project의 20달러 hard limit은 알림과 별개로 유지한다.
- 알림 workflow 실패는 AI 비용 관측 문제로 처리하며 기록 저장·조회·동기화 또는 `Production health` 재시도를 유발하지 않는다.
- 월 경계는 비용 원장과 동일하게 UTC다. 임계치 issue의 제목에 포함된 월과 금액으로 중복 여부를 확인한다.

## 백업

- `더보기 → 기기 암호화 백업`에서 부모 각 기기의 파일을 월 1회 또는 큰 migration 전에 저장한다.
- 비밀번호를 잊으면 복원할 수 없으므로 파일과 비밀번호는 서로 다른 안전한 위치에 보관한다.
- 화면의 마지막 시각은 browser가 파일 저장·공유를 요청한 시각이다. 실제 파일 앱 또는 다운로드 목록에서 파일 존재를 확인해야 완료다.
- Supabase project 삭제·교체 전에는 두 기기의 파일을 만들고 복호화 preview까지 확인한다.

## 배포

1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, UI 변경이면 `npm run test:e2e`를 통과한다.
2. DB 변경이면 `npm run db:test` 후 migration을 app보다 먼저 적용해 구버전 client와의 전후 호환을 확인한다.
3. GitHub quality workflow와 Vercel production 배포 성공을 확인한다.
4. production의 CSP 등 보안 header, OTP, 기록 한 건, 동기화 상태를 확인한다.
5. 동기화 변경이면 Supabase 요청량·CPU를 확인하고 두 기기 종료/수정 수렴을 확인한다.

## 장애

- CPU 급등·health 실패 시 새로고침과 수동 동기화를 반복하지 않는다.
- client 배포를 먼저 멈춰 추가 요청을 차단하고 각 기기 암호화 백업을 확보한다.
- project 삭제 전에 SQL/Auth 연결 정보를 보존하고, pause/resume은 백업 후 한 번만 시도한다.
- 상세 순서는 [`implementation-guardrails-ko.md`](implementation-guardrails-ko.md)의 장애 대응 절을 따른다.
- 한 기기만 `동기화 대기`와 `연속 실패`가 늘면 로그아웃·browser data 삭제를 하지 않는다. 먼저 암호화 백업을 만들고 `확인 필요`에서 아이·종류·시각·현재값·이유를 확인해 수정 또는 삭제한 뒤 수동 동기화 한 번으로 queue 감소를 확인한다.

## 공개 제공 전 추가할 것

- DB CPU, RPC 실패율과 요청량의 provider-side 자동 경보
- 자동 원격 백업과 정기 복구 훈련
- session 목록·원격 철회, owner 본인확인과 계정 복구
- 전용 transaction email provider와 도메인
