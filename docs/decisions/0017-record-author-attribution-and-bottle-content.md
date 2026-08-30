# ADR 0017 — 기록 작성자와 젖병 수유 내용 구분

## 상태

Accepted — 2026-08-31

## 배경

타임라인은 모든 기록 작성자를 현재 사용자처럼 표시해 두 부모 중 누가 입력했는지 알 수 없었다. 또한 ml로 먹인 기록은 분유뿐 아니라 유축 모유일 수 있지만 빠른 입력과 여러 조회 화면이 모두 분유로 표시했다. 서버는 이미 `care_events.created_by / updated_by`와 `feeding_details.milk_type`을 보유한다.

## 결정

1. 새 로컬 event는 현재 인증 사용자 UUID를 `createdBy / updatedBy`에 함께 저장한다.
2. 서버 pull은 `created_by / updated_by`를 IndexedDB에 보존한다.
3. 가족 beta에서는 `owner / parent`를 각각 `아빠 / 엄마`, `パパ / ママ`로 표시한다. UUID가 아직 없으면 현재 사용자를 추측하지 않는다.
4. IndexedDB v5 migration은 기존 데이터와 pending mutation을 유지하고 pull cursor만 한 번 초기화한다. 기존 bounded pull이 서버 작성자 메타데이터를 다시 받으며 별도 polling·query·mutation을 만들지 않는다.
5. 젖병 입력은 저장 전에 `FORMULA / EXPRESSED_BREAST_MILK`를 선택하고 두 종류 모두 ml 또는 양 모름을 기록한다.
6. 종류별 명칭은 타임라인·수정·병원 원자료·revision·backup에서 유지한다. 합산 지표는 특정 종류로 오해되지 않도록 `젖병 / 哺乳びん`으로 표시한다.

## 결과

- 두 기기에서 작성자 표시가 현재 로그인 계정이 아니라 실제 생성자를 따른다.
- 기존 기록도 서버 메타데이터가 있으면 제한 동기화로 보강된다.
- 분유와 유축 모유가 같은 양 단위를 사용하면서도 의미는 섞이지 않는다.
- v0.3.6 배포 시 Supabase schema 또는 새 RPC는 필요하지 않으며 기존 동기화 상한도 바뀌지 않는다.
