# ADR 0006: 두 부모의 열린 앱은 30초마다 저부하 증분 동기화한다

- 상태: Accepted
- 날짜: 2026-08-27
- 관련 범위: v0.1 가족 동기화, 모유 타이머

## 배경

가족 dogfood에서 한 부모가 모유 수유를 종료했지만 계속 foreground로 열려 있던 다른 부모의 앱에는 활성 타이머가 남는 문제가 확인됐다. 서버에는 `ended_at`과 닫힌 segment가 정상 저장됐고, 새로 열린 기기는 완료 상태를 표시했다. 기존 v0.1 trigger는 앱 시작·화면 복귀·온라인 복귀·로컬 write뿐이라 화면을 계속 열어 둔 기기는 원격 변경을 받지 못했다.

또한 LWW migration 이전의 `sync_care_event`는 update에서 `ended_at`은 저장하면서 `care_events.updated_at`을 갱신하지 않았다. 이미 active row를 받은 incremental client는 같은 row의 완료를 cursor 이후 변경으로 인식하지 못할 수 있었다.

## 결정

1. 로그인한 앱이 foreground/visible인 동안 30초마다 기존 incremental push/pull을 실행한다.
2. hidden 상태에서는 polling하지 않는다. 동일 scope의 실행은 기존 in-process promise와 Web Lock으로 중복 방지한다.
3. 실패 시 기존 30초~30분 지수 backoff를 그대로 적용하고, 한 pass의 mutation group 상한 25개를 유지한다.
4. v0.2 Realtime은 30초 polling을 즉시 제거하는 전제가 아니라 변경 신호의 지연과 실제 부하를 측정한 뒤 보조 또는 대체한다.
5. 구버전 함수가 만든 `ended_at/deleted_at > updated_at` row는 실제 완료·삭제 시각을 `client_edited_at`에 반영하고 `updated_at`을 migration 실행 시각으로 한 번 touch해 모든 기존 cursor가 다시 받게 한다.
6. 완료된 remote breast event를 적용할 때 해당 기기의 `activeTimers`에서 같은 event를 반드시 제거한다.

## 결과

- 다른 부모의 종료는 열린 기기에도 통상 30초 이내 반영된다.
- polling은 두 부모의 visible app에서만 저빈도로 실행되며, mutation retry 폭주 경로와 분리된다.
- 기존에 남은 유령 타이머도 timestamp repair 뒤 다음 pull에서 제거된다.
