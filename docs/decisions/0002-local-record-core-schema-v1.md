# ADR 0002: IndexedDB schema v1을 로컬 기록 원본으로 사용한다

- 상태: Accepted
- 날짜: 2026-08-26
- 관련 범위: Phase 1 local record core

## 배경

Phase 0의 기록은 React 메모리에만 있어 새로고침하면 사라졌고 예시 기록과 실제 기록을 구분할 수 없었다. HARUWA의 핵심 입력은 새벽·오프라인 상황에서도 네트워크와 무관하게 완료돼야 하며, 이후 부모 간 Supabase 동기화를 추가해도 UI가 원격 table에 직접 의존하지 않아야 한다.

## 결정

1. Dexie가 관리하는 IndexedDB schema v1을 UI가 읽는 로컬 원본으로 사용한다.
2. schema v1은 `babies`, `careEvents`, `feedingDetails`, `feedingSegments`, `diaperDetails`, `appState`, `localMutations`를 포함한다.
3. 모든 care event는 명시적인 `babyId`, 발생 시각, version, soft-delete 시각을 가진다.
4. 모유 수유 시간은 좌우 합계가 아니라 timestamp segment를 원본으로 저장한다.
5. 기록 생성·수정·삭제와 향후 sync mutation 생성은 같은 Dexie transaction 경계에 둔다.
6. 삭제된 event payload는 현재 로컬에서 유지하여 실행 취소와 Phase 2의 30일 복구·tombstone sync에 연결한다.
7. UI는 `CareRepository`와 reactive snapshot을 통해서만 IndexedDB에 접근한다.

## 결과

- 새로고침과 앱 재실행 뒤에도 기록과 활성 타이머가 유지된다.
- 여러 아이 기록과 24시간 집계를 `babyId`로 분리할 수 있다.
- Phase 2는 UI를 다시 작성하지 않고 local mutation queue 뒤에 Supabase push/pull을 연결할 수 있다.
- 현재 기기 저장소를 지우거나 기기를 잃으면 복구할 수 없으며, 이 한계는 Supabase sync와 암호화 backup이 구현될 때까지 화면에 명시한다.
- 이후 schema 변경은 기존 row를 삭제하지 않는 forward migration과 pending mutation fixture test를 반드시 포함한다.
