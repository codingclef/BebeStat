---
sources:
  - components/FeedingIntervalSettings.tsx
  - components/BebeStatApp.tsx
  - lib/use-care-data.ts
  - lib/care-repository.ts
  - lib/next-feeding.ts
  - lib/feeding-interval-sync.ts
  - lib/remote-sync.ts
  - supabase/migrations/20261207020000_shared_baby_feeding_intervals.sql
  - app/api/internal/feeding-notifications/route.ts
tests:
  - lib/feeding-interval-sync.test.ts
  - lib/next-feeding.test.ts
  - e2e/mobile-regressions.e2e.ts
  - e2e/weekly-pattern-sync.e2e.ts
  - supabase/tests/shared_feeding_intervals.test.sql
  - app/api/internal/feeding-notifications/route.test.ts
---
# 가족 간 아이별 수유 간격 동기화

[기능 목록](INDEX.md)

## 목적과 범위

같은 가족의 두 보호자가 아이별로 모유·유축 모유와 분유 간격을 각각 공유한다. 오프라인에서 저장한 기기와 다른 보호자의 기기가 동기화 전까지 서로 다른 값을 보일 수 있다. **이 기기 저장 → 서버 반영 → 상대 기기 수신 → 알림 대상 선정 → 실제 수신**을 각각 확인한다.

기준은 [ADR 0030](../decisions/0030-shared-baby-feeding-intervals.md)와 [운영 사양](../product/current-v0.3-spec-ko.md)의 ‘다음 수유 예상 간격’이다. [ADR 0024](../decisions/0024-configurable-home-feeding-estimate.md)에서 ADR 0030이 대체한 기기별 간격과 고정 푸시 간격을 다시 적용하지 않는다. [ADR 0023](../decisions/0023-feeding-overdue-web-push.md)의 기기별 동의, 직수 종료 조건과 1시간 후보 창은 유지한다.

## 진입과 구현

| 단계 | 확인할 구현과 상태 |
|---|---|
| 입력 | 더보기 → 다음 수유 예상 간격 → 설정할 아이 → 분유 시간·분 또는 모유·유축 모유 시간·분. FeedingIntervalSettings에서 공유 안내와 저장 상태를 본다. |
| 저장·표시 | BebeStatApp → use-care-data → CareRepository.saveFeedingIntervals → 아이·유형별 로컬 행. feedingIntervalsForBaby는 pending을 saved보다 먼저 본다. nextFeedingEstimate는 마지막 수유 시작 시각에 간격을 더한다. |
| 전송 | remote-sync의 작업 큐 → pushFeedingInterval → set_baby_feeding_interval → baby_feeding_intervals. 전송 전과 응답 처리 시 같은 범위와 편집 ID인지 확인한다. |
| 수신 | remote-sync → applyFeedingIntervals. 대기 편집이 있거나 다른 가족 범위이면 덮어쓰지 않는다. 저장된 수정 시각과 편집 ID로 이전 값을 거른다. |
| 알림 | 내부 feeding-notifications 경로 → claim_due_feeding_notifications_v2 → 대상별 sendNotification. 서버에 동기화된 최신 분류 가능 수유의 시작 시각에 해당 아이·유형의 간격을 더한다. 로컬 pending 자체는 서버의 알림 기준이 아니다. |

## 검증 시나리오

| ID | 준비와 조작 | 판정 기준과 근거 |
|---|---|---|
| local | 분유를 기록하고 기본 3시간에서 3시간 20분으로 변경한다. 홈을 확인하고 다시 연다. | 시작 시각에서 200분 뒤로 계산되고 재로딩 후에도 유지된다. 모유·유축 모유 기본값은 150분이다. mobile-regressions의 changes the formula estimate 참조. |
| offline | 같은 가족의 보호자 A·B와 첫째 3시간, 둘째 5시간을 준비한다. A를 오프라인으로 바꾸고 첫째 분유를 4시간으로 설정한다. | A는 로컬 저장 안내와 4시간, B는 3시간이다. 모의 서버에 아직 첫째 변경이 없어야 한다. |
| reconnect | A가 다시 온라인이 되어 240분이 전송되면 B에서 지금 동기화를 누른다. 둘째로 전환한다. | B의 첫째는 4시간, 둘째는 5시간이다. weekly-pattern-sync의 shares an offline child interval 테스트가 두 단계를 한 번에 다룬다. |
| isolation | 첫째의 분유만 변경한 뒤 같은 아이의 모유·유축 모유와 둘째의 분유를 확인한다. | 기존 두 간격이 유지된다. feeding-interval-sync의 keeps different children and milk types apart 참조. |
| racing-edit | A의 편집 요청이 끝나기 전에 같은 항목을 다시 수정한다. 이전 응답 또는 pull을 뒤늦게 처리한다. | 최신 pending이 지워지지 않는다. 서버가 더 최신이면 오래된 편집을 반복 전송하지 않는다. feeding-interval-sync 단위 테스트 참조. |
| boundary | 격리 DB에서 타 가족 계정, 오래된 편집, 허용 시간을 넘는 미래 시각, 보관된 아이를 구분한다. | shared_feeding_intervals.test.sql에서 타 가족 쓰기는 FAMILY_ACCESS_DENIED, 오래된 요청은 최신 값 반환, 5분 초과 미래는 INVALID다. 보관된 아이의 MISSING은 함수 정의와 모의 단위 테스트에서 확인하며 실제 DB 검사는 별도로 필요하다. |
| due | 격리 SQL 테스트에서 09시 분유 기록에 4시간을 적용하고, 이어서 유축 모유 165분 사례를 확인한다(UTC). | 12:59:59에는 대상 없음, 13시에는 두 기기다. 유축 모유는 15:50 두 기기 선점 후 15:51 중복 없음. route.test.ts의 모의 발송 응답과 실제 푸시 서비스 접수, 기기 수신을 따로 확인한다. |

## 보존할 동작과 주의점

- 새 설정은 1~8시간, 10분 단위이며 8시간의 분은 00이다. 이전 기기 설정은 사용자가 적용한 아이의 공유값이 비어 있는 유형에만 옮긴다. 이때 기존 15분 단위 값도 보존한다.
- 가족 모드에서는 IndexedDB v10, v10 서비스 워커 준비와 인증 복원을 확인한다. 간격도 동기화 한 번당 최대 25개 한도를 공유한다. 별도 폴링과 충돌 자동 재시도를 추가하지 않는다. 가족 동기화 처리 상한과 재시도 규칙은 [구현 안전 기준](../engineering/implementation-guardrails-ko.md)를 따른다.
- 홈 예상이 안 보이면 최신 수유의 유형, 진행 중 직수, 선택 아이를 확인한다. 예상 카드의 부재만으로 동기화 실패를 판정하지 않는다.
- 모의 RPC는 실제 DB 권한이나 알림 도착을 검증하지 않는다. 실사용자 계정과 푸시 구독으로 재현하지 않는다.
