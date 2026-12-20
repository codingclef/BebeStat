# BebeStat 가족 beta 운영 runbook

> 대상: v0.3 가족 2인 production
> 갱신일: 2026-12-13

## 평상시

- GitHub `Production health`가 6시간마다 운영 앱 shell을 확인한다.
- repository secret `BEBESTAT_SUPABASE_URL`, `BEBESTAT_SUPABASE_PUBLISHABLE_KEY`를 설정하면 같은 workflow가 Auth와 Data API도 확인한다.
- 운영 환경 변수는 `BEBESTAT_*` 이름을 사용한다. 초대 서명 키와 수유 알림 cron 키의 이름을 옮길 때는 기존 값을 사용한다. cron 키는 Supabase Vault의 값과 일치해야 한다.
- workflow 실패 알림에는 건강정보·이메일·record payload를 넣지 않는다.
- Supabase schema/RPC/RLS 변경은 local `npm run db:test`와 GitHub `Database security`가 모두 성공한 뒤 production에 적용한다.
- 동기화 코드를 바꾼 배포만 Supabase dashboard의 API 요청량, DB CPU, 5xx를 배포 직후 수동 확인한다. 가족 beta에서 별도 유료 관측 stack은 운영하지 않는다.

## AI 비용 알림

- BebeStat 전용 OpenAI project에 월 20달러 hard limit과 25%(5달러)·50%(10달러) spend email alert를 설정한다. project·organization owner가 알림을 받는다.
- Supabase service-role key를 GitHub에 저장하지 않는다. DB의 `ai_cost_alerts` 표식은 서버 비용 제어에만 사용하고 외부 알림 workflow가 읽지 않는다.
- 5달러 알림은 사용량 추세와 중복 호출을 확인하고, 10달러 알림은 신규 AI turn 중단 여부를 검토한다. 15달러 application kill과 OpenAI 전용 project의 20달러 hard limit은 알림과 별개로 유지한다.
- OpenAI 알림 미수신은 AI 비용 관측 문제로 처리하며 기록 저장·조회·동기화 또는 `Production health` 재시도를 유발하지 않는다.
- 월 경계는 provider billing과 서버 비용 원장 모두 UTC 기준으로 확인한다.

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

### 수유 알림 최초 설정

1. `web-push generate-vapid-keys`로 한 쌍을 만들고 Vercel에 `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT=https://bebestat.vercel.app`, 무작위 `BEBESTAT_NOTIFICATION_CRON_SECRET`을 설정한다.
2. Supabase Vault에 production URL을 `bebestat_app_url`, 같은 cron secret을 `bebestat_notification_cron_secret` 이름으로 저장한다.
3. migration 적용 뒤 service role로 `select public.configure_feeding_notification_jobs();`를 한 번 실행한다. `cron.job`에서 `bebestat-feeding-notifications`가 1분마다, `bebestat-feeding-notification-cleanup`이 매일 03:17 UTC에 실행되도록 각각 하나씩 등록되었는지 확인한다.
4. 발송 실패를 조사할 때 `feeding_notification_deliveries`의 식별자·상태·HTTP code만 확인한다. endpoint나 key를 출력하거나 알림 문구·아이 이름을 별도 log에 남기지 않는다.
5. 장애 시 두 cron job을 먼저 중지한다. 기록 원자료와 활성 구독은 삭제하지 않으며, 전달 이력·비활성 구독 cleanup은 14일·회당 500건 상한을 유지한다.

### 아이 사진 최초 설정

1. 새 마이그레이션을 격리된 Supabase에서 먼저 적용한다. 합성 가족의 역할별 조회·편집, 구성원 회수, 아이 보관, 교체 후 원본 파일의 실제 삭제를 확인한다. iPhone Safari·홈 화면 앱과 Android Chrome·홈 화면 앱에서 사진 선택, 확대, HEIC 열기 또는 JPG/PNG 안내, 초점과 안전 영역을 확인한다.
2. 필수 GitHub 검사와 독립 검토가 끝나면 운영 migration을 먼저 반영한다. `bebestat-child-photos` 버킷 설정에서 비공개, 96 KiB, JPEG 전용, 버전 관리 `DISABLED`를 확인한다. 첫 앱 배포의 `NEXT_PUBLIC_BEBESTAT_CHILD_PHOTOS_ENABLED`와 `BEBESTAT_CHILD_PHOTOS_ENABLED`는 기본 `false`로 둔다.
3. Vercel의 서버 환경 변수 `BEBESTAT_CHILD_PHOTO_CLEANUP_SECRET`과 Supabase Vault의 `bebestat_child_photo_cleanup_secret`에 같은 별도 비밀값을 설정한다. 내부 정리 POST를 호출해 빈 대기열에서 `200`을 확인한 뒤 서비스 역할로 `select public.configure_bebestat_child_photo_cleanup();`를 한 번 실행한다.
4. `cron.job`에 `bebestat-child-photo-cleanup`이 5분마다 하나만 실행되는지, 출발 프로젝트에서 `pg_net`의 성공 응답을 받는지 확인한다. 두 기능 플래그는 실기기·권한·정리 검증이 끝난 뒤 활성화한다. 브라우저 플래그의 값은 빌드 시 확정되므로 앱을 다시 빌드한다.
5. 사진 접근을 중단할 때 두 기능 플래그를 끈다. 기기 저장소 수명주기 정리 코드와 원격 정리 작업을 유지하는 배포를 사용한다. 가족 베타 운영 점검에서 주 1회 식별자 없이 정리 대기 건수를 확인한다. 정리 대기 건이 오래 남으면 서비스 역할로 `bebestat_child_photo_assets`에서 `cleanup_attempts = 6`과 비활성 상태를 확인한다. 원인을 해결한 뒤 대상 행의 `cleanup_attempts`를 0, `cleanup_claim`을 NULL, `purge_after`를 현재 시각으로 설정해 재개한다. 전송 결과가 불분명한 행은 단순 조회 실패만으로 삭제 처리하지 않는다. 비밀값, 사진 경로·바이트, 사용자 식별자를 공개 로그에 남기지 않는다.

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

### BebeStat 운영 주소와 저장소 이전

- 운영 Supabase Auth의 기본 URL과 허용 주소를 `https://bebestat.vercel.app`으로 확인한다. Vault의 URL 값과 Vercel의 `WEB_PUSH_SUBJECT`도 새 주소를 사용한다. 인증과 수유 알림 라우트가 준비된 뒤 이전 Vercel 도메인 연결을 해제한다.
- 이전 RPC 이름을 제거하기 전에 운영 도메인과 미리보기 브랜치 주소가 BebeStat 이름을 호출하는 배포에 연결됐는지 확인한다. 적용 뒤 `bebestat_health`가 응답하고 이전 이름이 Data API에서 사라졌는지 확인한다. 기록 동기화 복구에는 BebeStat 저장소와 RPC를 모두 지원하는 배포를 사용한다. [ADR 0033](../decisions/0033-retire-legacy-rpc-names.md)

- 기록별 DB 잠금 이름을 전환할 때는 첫 migration 커밋 이후 이전 트랜잭션이 모두 끝난 것을 확인하고 두 번째 migration을 적용한다. [ADR 0034](../decisions/0034-retire-legacy-device-support.md)
