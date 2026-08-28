# ADR 0012 — v0.2 관찰 기록과 bounded sync wrapper

## 상태

Accepted — 2026-08-29

## 배경

v0.2는 수면, 체중, 체온, 특이사항을 추가해야 한다. 2026-08-27에는 version conflict 재시도와 겹친 sync trigger가 Supabase CPU를 소진한 사고가 있었으므로, 새 기록을 위해 별도 자동 동기화 흐름이나 재귀 RPC를 추가할 수 없다.

## 결정

1. `SLEEP / MEASUREMENT / OBSERVATION`을 기존 `care_events` 식별자·LWW·tombstone 경계에 포함한다.
2. 측정값과 특이사항은 각각 `measurement_details`, `health_observation_items`에 저장한다.
3. `sync_care_event_v2`는 기존 `sync_care_event`를 정확히 한 번 호출한다. 자신을 호출하지 않으며 trigger도 만들지 않는다.
4. 기존 core가 `APPLIED`를 반환한 경우에만 새 detail을 같은 DB transaction에서 갱신한다. `STALE_IGNORED`와 `DUPLICATE`에서는 즉시 반환한다.
5. wrapper에도 statement timeout 5초와 lock timeout 2초를 유지한다.
6. 새 event도 로컬 event/detail/mutation을 하나의 Dexie transaction에 저장하며 pull 적용은 mutation을 만들지 않는다.
7. 분석은 client의 순수 계산이며 원격 query나 자동 sync를 발생시키지 않는다.
8. Realtime은 v0.2 출시 조건에 넣지 않고 기존 bounded polling/pull을 유지한다.

## 결과

- 기존 LWW, edit ID idempotency, 한 pass 25 entity, backoff, Web Lock을 그대로 재사용한다.
- 새 상세값이 stale edit 때문에 최신값을 덮어쓰지 않는다.
- wrapper에 validation 오류가 나면 PostgreSQL transaction 전체가 rollback되어 event만 남는 부분 적용이 발생하지 않는다.
- Realtime 지연 개선은 보류되지만 과부하 경계를 넓히지 않는다.

## 필수 회귀 검증

- 새 event 한 건은 한 mutation group과 RPC 한 번으로 전송한다.
- wrapper가 기존 core를 한 번만 호출하고 자신을 호출하지 않는 정적 test를 유지한다.
- remote detail pull은 local mutation을 만들지 않는다.
- 이전 v0.1 backup처럼 새 detail 배열이 없는 version-1 파일도 계속 읽는다.
