# ADR 0011: 기기 설정은 로컬에 유지하고 revision 복구는 사용자 요청에만 제한한다

- 상태: 채택
- 결정일: 2026-08-29
- 적용 버전: v0.1 안정화

## 배경

한국어·일본어와 밝기 설정이 앱을 다시 열 때 초기화되면 새벽의 한 손 기록에 불필요한 조작이 생긴다. 반면 이 값은 가족 전체의 건강 기록이 아니라 각 부모 기기의 사용 환경이므로 원격 계정 설정으로 동기화할 필요가 없다.

같은 기록의 동시 수정은 LWW로 자동 수렴하고 밀린 값은 Supabase `record_revision_history`에 30일간 보관한다. 이력 확인·복구가 없으면 잘못 덮인 값을 사용자가 되돌릴 수 없지만, 화면 진입이나 sync 때마다 이력을 자동 조회하면 원격 부하와 feedback loop가 늘어난다.

## 결정

1. 표시 언어와 테마 선택은 `localStorage`에 기기별로 저장한다. 건강 기록과 인증 정보는 넣지 않는다.
2. 테마 기본값은 `system`이며 `prefers-color-scheme` 변경을 실행 중에도 반영한다. 사용자는 `system`, `light`, `dark`를 명시적으로 고를 수 있다.
3. revision history는 원격 family에서 설정의 `수정 이력과 충돌`을 사용자가 직접 열 때만 조회한다.
4. 조회 대상은 `CARE_EVENT`이고 최신 30건으로 제한한다. service 함수의 절대 상한은 50건이다. 자동 polling과 sync callback 재조회는 금지한다.
5. local legacy conflict는 같은 명시적 동작에서 최대 20건만 확인하며 raw payload를 화면에 표시하지 않는다.
6. 과거 값 복원은 새 사용자 수정으로 취급한다. IndexedDB에서 event/detail/segment 변경과 mutation 생성이 한 transaction에서 한 번만 일어난다.
7. soft-deleted event도 같은 복원 transaction에서 `deletedAt`을 제거한다. `RESTORE`와 `UPDATE` 두 원격 작업을 연쇄하지 않는다.
8. 현재 family에서 archive되지 않은 아이에 속하지 않거나, 열린 수유 segment처럼 완결되지 않은 payload는 복원 버튼을 비활성화한다.

## 결과

- iPhone과 Android PWA를 다시 열어도 각 기기의 언어와 야간 화면 선택이 유지된다.
- OS 테마를 따르려는 사용자는 별도 조작 없이 시스템 변경을 적용받는다.
- 덮인 기록은 30일 안에 확인하고 명시적으로 되돌릴 수 있다.
- 이력 조회와 복원이 render·sync trigger와 분리되어 Supabase 요청 증폭 경로가 생기지 않는다.
- 현재는 care event만 복구하며 아이 프로필 revision 복구는 별도 범위로 남는다.

## 회귀 테스트

- 지원하지 않는 저장값은 한국어와 system 테마로 안전하게 fallback하는지
- 시스템 다크 모드와 수동 light/dark 우선순위가 올바른지
- server snake_case와 client camelCase 이력이 동일한 update input으로 바뀌는지
- 0ml와 양 모름을 복원할 때 구분하는지
- 삭제된 event 복원이 mutation 한 건만 생성하는지
- 불완전한 수유 이력을 복원하지 않는지
