# ADR 0009: legacy conflict release와 백업 복원 sync를 한정한다

- 상태: 채택
- 결정일: 2026-08-28
- 적용 버전: v0.1 안정화

## 배경

2026-08-27 사고의 직접 위험은 영구 conflict가 다시 queue로 돌아가 같은 원격 요청을 반복할 수 있다는 점이었다. 또한 큰 백업을 복원한 직후 queue 크기만큼 sync pass를 연속 실행하면 pass당 25개 제한을 지켜도 짧은 시간에 요청이 몰릴 수 있다.

## 결정

### Legacy conflict migration

1. 격리된 conflict를 LWW RPC로 이전하기 위한 mutation에는 `originConflictId`를 저장한다.
2. 해당 migration mutation만 있는 group은 원격으로 한 번만 전송한다.
3. 구형 server가 다시 version conflict를 반환하면 mutation을 terminal 처리하고 새 conflict를 만들지 않는다.
4. migration mutation 뒤에 사용자의 새 수정 mutation이 있으면 전체를 migration retry로 간주하지 않는다. 새 수정은 별개의 edit로 격리될 수 있다.

### Backup restore

1. 복원 transaction은 새 scope의 local row와 mutation queue를 먼저 완성한다.
2. 복원 직후에는 기존 pass 상한인 25 entity group을 한 번만 즉시 동기화한다.
3. 남은 queue는 앱이 보이는 동안 30초 자동 sync로 재개한다.
4. 앱 종료·네트워크 단절 뒤에도 IndexedDB queue가 재개 지점이다. 별도 loop counter를 메모리에 유지하지 않는다.

## 결과

- 하나의 legacy conflict가 반복해서 새 conflict를 만드는 순환 경로가 사라진다.
- 큰 백업 한 번이 연속 RPC burst로 변하지 않는다.
- 복원 완료 직후 모든 기록이 서버에 올라가지는 않을 수 있으므로 pending 개수와 마지막 성공 시각을 계속 표시한다.

## 회귀 테스트

- release mutation이 다시 conflict를 받아도 RPC가 한 번뿐이고 unresolved conflict가 생기지 않는지
- release 뒤 사용자가 새로 수정한 값은 조용히 폐기되지 않는지
- backup restore callback이 즉시 sync pass를 정확히 한 번만 실행하는지
- 한 sync pass가 25 entity group을 넘지 않는지
