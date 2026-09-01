# ADR 0020 — 젖병 수유 소요 시간을 선택 상세값으로 저장

## 상태

Accepted — 2026-09-02

## 배경

젖병 수유는 분유 또는 유축 모유의 섭취량만 저장해 실제로 먹는 데 얼마나 걸렸는지 남길 수 없었다. 모유 수유에는 timestamp segment가 있지만 젖병은 사용자가 완료 후 한 번에 입력하는 기록이므로 같은 active timer 모델을 재사용하면 진행 중 상태, 일시정지, 상대 기기 종료 의미가 불필요하게 섞인다.

## 결정

1. 젖병 수유 시간은 `feeding_details.duration_seconds`에 선택값으로 저장한다. `care_events.ended_at`과 `feeding_segments`는 사용하지 않는다.
2. 빠른 기록과 수정 화면은 분·초를 직접 입력한다. 두 칸이 모두 비어 있으면 `null`, 하나라도 입력하면 합계 1초~21,600초만 허용한다.
3. 기존 기록과 구버전 백업의 필드 누락은 `null`로 migration·복원한다. `null`은 `0초`로 표시하거나 분석하지 않는다.
4. 시간은 타임라인, 기록 수정, 병원 원자료·CSV, revision 복원, 암호화 백업과 중복 검토에서 같은 domain 값으로 보존한다.
5. Supabase는 기존 `sync_care_event_v2`를 바꾸지 않고, 이를 정확히 한 번 호출하는 `sync_care_event_v3`에서 새 필드만 반영한다. 오래된 v2 client의 수정 payload에 키가 없으면 이미 저장된 시간을 지우지 않는다.
6. client는 젖병 상세에 `durationSeconds` 키가 있는 mutation만 v3로 전송한다. 다른 care event의 RPC, 30초 foreground polling, 한 pass 25 entity, backoff와 timeout은 유지한다.
7. 실시간 젖병 타이머는 이 결정의 범위가 아니다. 필요하면 별도 UX·background·동시성 설계 후 추가한다.

## 결과

- 양과 종류에 더해 실제 섭취 소요 시간을 선택적으로 기록하고 나중에 고칠 수 있다.
- 모유 active timer와 젖병의 수동 소요 시간이 서로의 진행 상태를 만들거나 종료하지 않는다.
- additive DB-first 배포가 필요하다. `sync_care_event_v3` migration과 Database security 검사가 먼저 통과한 뒤 v0.3.8 client를 배포한다.
- 범위를 벗어난 legacy 값은 해당 entity만 `확인 필요`로 격리하며 같은 queue의 다른 기록과 Supabase 요청 상한은 유지한다.
