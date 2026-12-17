# BebeStat 구현 안전수칙과 회귀 방지 기준

> 상태: 구현 시 반드시 지켜야 하는 필수 규칙
> 갱신일: 2026-09-01
> 관련 사고: 2026-08-27 Supabase CPU 100% 및 health check 실패

이 문서는 권장사항 모음이 아니다. 기록 손실, 다기기 불일치, 원격 DB 과부하를 막기 위한 구현 불변 조건과 배포 승인 기준이다. 동기화, 저장소, migration, 인증, 백업, 삭제, 수유 타이머를 변경하기 전에 반드시 읽는다.

## 1. 사고에서 고정한 원칙

Supabase 장애 당시 구형 `VERSION_CONFLICT`를 재시도 가능한 오류로 취급한 client가 같은 mutation을 반복 전송할 수 있었다. 여러 sync trigger가 겹치며 요청이 증폭되면 작은 가족용 앱도 DB CPU와 health check를 소진할 수 있다.

따라서 다음은 절대 허용하지 않는다.

- 성공할 때까지 반복하는 무한 retry
- React render, state 변경, Dexie `liveQuery` 결과를 직접 sync 재호출 조건으로 만드는 feedback loop
- pull로 받은 원격 row를 저장하면서 새 local mutation을 만드는 구조
- `VERSION_CONFLICT`, `STALE_IGNORED`, `DUPLICATE`를 네트워크 장애처럼 자동 재전송
- 여러 탭·PWA·foreground trigger가 같은 family sync를 동시에 실행
- 호출 횟수, timeout, backoff 상한이 없는 원격 작업

## 2. 로컬 우선 데이터 불변 조건

1. 사용자의 기록 성공 여부는 IndexedDB transaction 성공으로 결정한다. Supabase 응답을 기다린 뒤 기록 완료로 표시하지 않는다.
2. care event/detail/segment 변경과 해당 local mutation 생성은 같은 Dexie transaction에서 처리한다.
3. 서버 장애 중에도 새 기록·수정은 로컬에 남고 `동기화 대기`로 표시한다.
4. pull 적용 경로는 `localMutations`에 절대 쓰지 않는다.
5. pending mutation이 있는 remote entity는 덮어쓰지 않고 cursor도 그 row 너머로 이동하지 않는다.
6. 로그아웃은 pending mutation을 확인하고, 동기화 완료 후 해당 family scope의 로컬 건강 데이터를 제거한다.
7. IndexedDB schema migration은 forward-only transaction으로 작성한다. 실패했다고 DB를 초기화하거나 기존 table을 통째로 지우지 않는다.
8. 기본 화면 snapshot은 기간 상한을 둔다. 오래된 원자료는 삭제하지 않고 compound index로 명시적으로 조회한다. 시작 시각을 기간 밖으로 옮긴 진행 중 수면은 같은 기간의 수정 시각 인덱스에서 찾아 홈에서 종료할 수 있게 한다.
9. 지원하는 browser에서는 `navigator.storage.persist()`를 한 번 요청하되 거절·미지원이 기록 실패가 되어서는 안 된다.
10. 측정값 range validation은 UI, repository, 백업 복원, sync 전송, DB constraint에 같은 기준으로 적용한다. 어느 한 경로도 IndexedDB 직접 입력을 신뢰하지 않는다.
11. 지원하는 모든 care event는 repository 저장 전 입력 검증과 sync 직전 공통 bundle 검증을 거친다. 확인 화면은 그 공통 판정 결과의 기록 종류·시각·현재값·이유를 표시하며 별도 원격 조회나 sync trigger를 만들지 않는다.

필수 회귀 테스트:

- local write와 mutation이 함께 생성되는지
- pull 적용 후 mutation 수가 증가하지 않는지
- pending row에서 cursor가 멈추고 다음 sync에서 원격 winner를 다시 받는지
- migration fixture에 pending mutation과 활성 타이머가 있어도 보존되는지
- 기본 snapshot 상한 밖의 원자료가 구간 timeline 조회와 전체 backup에는 남아 있는지
- snapshot 상한 밖이라도 validation으로 격리된 entity는 확인 화면에서 식별·수정·삭제할 수 있는지

## 3. Supabase 부하 상한

현재 production 상한은 다음과 같다. 값을 늘리려면 실제 측정 근거, 테스트, ADR이 필요하다.

| 항목 | 상한/규칙 |
|---|---|
| visible 자동 sync | 30초 간격 |
| hidden 상태 | polling 금지 |
| 한 sync pass | 서로 다른 entity 최대 25개 |
| 수동 sync | 마지막 시도 후 최소 10초 간격 |
| 자동 실패 backoff | 30초 → 2분 → 5분 → 15분 → 30분, 이후 30분 고정 |
| Supabase client 요청 | 10초 timeout, SDK DB retry 비활성화 |
| sync RPC | statement timeout 5초, lock timeout 2초 |
| 같은 React runtime | 실행 중 Promise를 공유하여 1개만 허용 |
| 같은 browser의 여러 context | family별 Web Lock, lock을 얻지 못하면 이번 실행 생략 |
| pull page | care event 최대 1,000개, 증분 cursor 사용 |

새로운 자동 sync trigger를 추가할 때는 기존 trigger와 동시에 발생하는 최악의 경우 호출 수를 먼저 계산한다. `setInterval`을 추가하거나 retry 횟수를 늘리는 것만으로 문제를 가리는 변경은 금지한다.

## 4. 오류 분류와 종료 조건

- `APPLIED`: 적용 완료. mutation 삭제.
- `STALE_IGNORED`: 다른 기기의 더 최근 수정이 이미 존재. 정상 완료로 보고 mutation 삭제.
- `DUPLICATE`: 같은 edit를 이미 처리함. 정상 완료로 보고 mutation 삭제.
- legacy `VERSION_CONFLICT`/`SYNC_CONFLICT`: mutation을 한 번 conflict로 격리하고 자동 재전송하지 않음.
- 503, timeout, offline 같은 일시적 오류: mutation을 보존하고 attempts/error를 기록한 뒤 bounded backoff로 다음 자동 기회를 기다림.
- 인증·권한·validation 오류: 자동 반복으로 해결되지 않으므로 사용자 또는 운영 확인 상태로 종료해야 함.
- 영구 validation 오류가 있는 entity는 RPC 호출 없이 `확인 필요`로 표시하고 같은 sync pass의 다른 entity 처리를 계속한다. 한 불량 mutation 때문에 전체 queue를 throw로 중단하지 않는다.
- `확인 필요`는 건수만 노출하지 않는다. 아이, 기록 종류, 발생 시각, 현재 저장값, 문제 이유와 가능한 수정·삭제 동작을 제공한다. raw payload 전체나 내부 오류 stack은 노출하지 않는다.
- 사용자가 값을 고치면 새 local mutation 한 건으로 표현하고, 자동 반복을 추가하지 않은 다음 bounded sync에서 같은 entity group을 정상 정리한다.

격리된 legacy conflict의 migration mutation에는 원본 conflict ID를 남긴다. 그 migration mutation만 있는 group이 다시 conflict를 받으면 mutation을 제거하고 새 conflict를 만들지 않는다. 사용자의 새 수정 mutation이 같은 group에 있으면 별개의 edit이므로 이 terminal 처리에 포함하지 않는다.

동일한 payload와 edit ID가 정상 결과 또는 영구 오류 뒤 두 번째 RPC를 만드는 코드는 회귀다.

## 5. 동시 수정과 삭제

1. 서로 다른 UUID의 기록은 중복처럼 보여도 자동 삭제하거나 병합하지 않는다.
2. 같은 UUID만 실제 수정 시각 우선 LWW를 적용하고 같은 시각은 mutation UUID로 결정한다.
3. client 수정 시각은 주기적으로 측정한 server clock offset으로 보정하고 서버보다 5분 넘게 미래인 값은 제한한다.
4. 삭제도 같은 LWW 규칙을 따른다. 오래된 offline 기기가 삭제된 row를 부활시키지 않도록 tombstone을 유지한다.
5. pull은 local pending mutation을 덮어쓰지 않는다.
6. 다른 기기에서 완료된 모유 event를 받으면 local `activeTimers`에서도 반드시 제거한다.
7. revision history는 사용자 동작으로만 읽고, 한 번에 최대 30건만 표시한다. React render, polling, sync 완료 callback에서 자동 조회하지 않는다.
8. 과거 care event 복원은 로컬 transaction 한 번과 mutation 한 건으로 표현한다. 삭제 복원과 값 수정을 별도 원격 요청으로 연쇄하지 않는다.
9. 복원 UI는 raw payload를 노출하지 않고, 현재 family에서 archive되지 않은 아이에 속하며 완결된 형식만 복원 가능하게 한다.
10. `sync_care_event_v2` 같은 확장 wrapper는 기존 LWW core를 한 번만 호출하고 `APPLIED`일 때만 상세 table을 변경한다. wrapper 자기 호출, trigger 기반 재호출, stale/duplicate 상세 재적용은 금지한다.
11. 수면 분류는 독립 수정 시각과 ID로 판정한다. 분류만 수정할 때 기록의 시작·종료·삭제 상태나 원래 LWW 시각을 바꾸지 않는다. 시간 수정과 분류가 한 group에 있으면 한 RPC에서 각각 판정한다. ([ADR 0025](../decisions/0025-explicit-sleep-classification.md))
12. 진행 중 수면의 수정 화면은 저장 입력에서 종료 시각을 생략한다. 서버에 종료가 저장된 뒤 열린 사본이 LWW에서 이겨도 실제 종료를 보존한다. 요청한 시작이 그 종료보다 늦으면 저장된 시작도 유지한다. 이 예외는 기존 RPC의 승인·재시도 규칙을 사용한다. ([ADR 0027](../decisions/0027-preserve-completed-sleep-end.md))

revision history 필수 회귀 테스트:

- server의 snake_case snapshot과 client의 camelCase stale payload가 같은 복원 input으로 변환되는지
- 진행 중인 open 수유 segment처럼 불완전한 이력은 복원 대상에서 제외되는지
- soft-deleted event를 복원해도 local mutation이 정확히 한 건만 생기는지
- 설정 화면을 열기 전에는 `record_revision_history` 원격 조회가 발생하지 않는지

## 6. 수유 타이머

1. elapsed의 원본은 interval tick이 아니라 segment의 `startedAt/endedAt`이다.
2. 같은 event의 방향 전환·일시정지·계속·종료 명령은 event별 queue에서 호출 순서대로 실행한다.
3. 시각 보정 조회도 queue 안에서 수행한다. 비동기 조회가 뒤 명령보다 늦게 끝나더라도 순서가 뒤집히면 안 된다.
4. pause 중 반대쪽 선택은 side 변경, 새 segment, `paused: false`를 한 transaction으로 저장한다.
5. pause 중 같은 쪽 선택은 아무 동작도 하지 않는다.
6. 다른 기기의 완료를 pull하면 열린 local segment와 active timer를 원격 완료 상태로 맞춘다.
7. 모유 타이머의 자동 종료는 좌우 segment의 실제 시간 합계 30분을 기준으로 하고 일시정지는 제외한다. background·재실행으로 늦게 처리해도 30분 도달 시각으로 segment와 event를 닫고, `updatedAt`은 실제 처리 시각으로 유지한다. 완료된 타이머의 중복 종료는 mutation을 만들지 않으며, 저장 실패 시 자동 반복하지 않고 오류와 수동 종료 경로를 유지한다.

필수 회귀 테스트:

- `pause → 반대쪽 → continue`를 await 없이 호출해도 segment 순서가 입력 순서와 같은지
- pause 중 반대쪽 선택만으로 새 방향이 실행되는지
- pause 중 같은 쪽 선택은 정지 상태를 유지하는지
- 상대 기기에서 종료한 event를 pull하면 local timer가 제거되는지
- 30분 직전에는 진행하고 정확히 도달하면 종료하며, 좌우 전환·일시정지·재실행에도 합계 30분으로 저장되는지
- 한도 이후 빠른 입력으로 생성된 segment는 자동 종료 시 한도 안으로 정리하고, 여러 context의 중복 종료가 추가 mutation을 만들지 않는지

## 7. 백업·복구와 migration

- 원격 project 삭제·교체 전에 각 실사용 기기의 암호화 백업을 확보하고 실제 복호화 preview까지 확인한다.
- backup에는 session, service role, SMTP credential, invite secret을 포함하지 않는다.
- 복원은 원본 family ID와 sync cursor를 복사하지 않고 새 scope와 새 mutation으로 재구성한다.
- 여러 기기 backup을 합칠 때 UUID가 같은 row와 내용이 유사한 row를 구분하고, 모호한 후보는 사용자 선택 없이 자동 병합하지 않는다.
- backup 복원 직후에는 pass당 최대 25 entity인 sync를 한 번만 실행한다. 남은 queue는 visible 30초 주기로 재개하며 한 사용자 동작으로 연속 pass를 돌리지 않는다.
- migration은 새 column/table/function을 적용한 뒤 기존 data와 pending client의 호환을 확인한다.
- 서버에 이미 있는 표시용 메타데이터를 기존 로컬 row에 보강할 때는 schema migration에서 mutation을 만들거나 별도 반복 query를 추가하지 않는다. 증분 pull cursor를 한 번만 되돌리고 기존 page·pass·timeout 상한 안에서 재수신한다.
- 새 detail table은 기기 backup·복원·scope purge·revision snapshot에 동시에 포함한다. 이전 backup에 새 배열이 없어도 읽을 수 있어야 한다.
- production migration 실패 시 project 삭제나 hard reset부터 하지 않는다. 읽기 전용 확인, backup, forward repair 순서로 대응한다.

## 8. 인증과 비밀정보

- 공개 signup은 비활성화한다.
- 이메일 OTP 요청은 실제 UTF-8 JSON 본문을 1,024바이트로 한정한다. 헤더가 없거나 실제 크기보다 작아도 본문을 제한하며, 초과한 요청은 계정 조회·OTP 발송 전에 기존 입력 오류로 종료한다. 이 제한은 속도 제한이나 계정 응답 통일을 대신하지 않는다.
- 초대 code는 지정 이메일과 일치하고 1시간만 유효하며 새 code 발급 시 이전 code를 무효화한다.
- `SUPABASE_SERVICE_ROLE_KEY`, SMTP app password, `BEBESTAT_INVITE_SECRET`은 client bundle, Git, browser storage, 로그, backup에 넣지 않는다.
- 브라우저에는 Supabase URL과 publishable key만 노출한다.
- RLS 우회가 필요한 작업은 server route 또는 제한된 security-definer RPC에서만 수행한다.
- migration마다 unrelated family read/write 차단 test를 유지한다.
- 이미 초대를 수락한 `family_members` 구성원은 소비된 초대 없이 같은 이메일로 OTP를 재요청할 수 있어야 한다. 첫 합류만 활성 초대를 요구한다.
- 이메일 기반 구성원 조회는 browser role에 공개하지 않고 `service_role` server route에서만 실행한다.
- detail/history table은 authenticated에 필요한 `SELECT`만 직접 허용하고 write는 검증된 bounded RPC로 제한한다.

## 9. Service worker와 offline shell

- service worker는 app shell과 같은 origin의 해시된 정적 asset만 cache한다.
- worker 설치 시 production HTML이 참조하는 `/_next/static/` asset을 명시적으로 준비한다. 새 홈 HTML은 해당 asset이 모두 준비된 뒤 캐시에 저장한다. 최초 page가 아직 worker control을 받지 않는다는 이유로 필요한 chunk가 누락되면 회귀다.
- 홈(`/`) 탐색 요청이 응답을 기다리는 도중 캐시를 사용하려면 홈 HTML이 `X-BebeStat-Home-Shell: 1`로 현재 기기 저장소 지원을 표시하고 해당 HTML이 참조하는 해시 asset이 같은 app shell 캐시에 모두 있어야 한다. 준비된 캐시가 없으면 시작한 요청을 계속 기다린다.
- `/api`, Supabase, 인증·건강정보 응답을 Cache Storage에 넣지 않는다.
- `skipWaiting`, 자동 `registration.update()`, `controllerchange` 강제 새로고침을 사용하지 않는다.
- 새 worker는 기존 앱 페이지가 모두 닫힌 뒤 기본 browser lifecycle로 활성화한다.
- service worker는 IndexedDB schema migration, 기록 삭제, mutation 전송을 담당하지 않는다.
- offline 시작용 identity cache에는 마지막으로 서버에서 확인된 사용자·가족 UUID, 이메일, 역할만 versioned metadata로 저장한다. 기록 payload, token, 초대 code와 비밀정보는 넣지 않고 로그아웃 시 제거한다.
- 로그인된 online 시작에서 가족 권한 조회가 실패했다고 `navigator.onLine`이 true인 상태로 오래된 identity를 적용하지 않는다. 명시적인 offline 상태에서만 마지막 검증 identity로 local scope를 연다.
- worker 파일을 변경하면 `node --check public/sw.js`, 안전정책 test, production 등록 여부와 offline 재실행을 확인한다.
- Web Push 권한은 사용자가 `수유 알림` switch를 누른 직접 동작 안에서만 요청한다. 권한 거절·미지원·구버전 worker는 자동 재요청이나 강제 worker 교체를 만들지 않는다.
- 수유 알림은 아이별 최신 수유만 대상으로 하고 `(subscription_id, care_event_id)` unique 제약으로 기기별 1회를 보장한다. 한 번 선점한 전달은 자동 재시도하지 않고, 1시간이 지난 대상은 보내지 않는다.
- 알림 전달 DB에는 endpoint·key·상태·식별자만 두고 알림 본문과 아이 이름을 저장하지 않는다. 전달 이력과 비활성 구독은 14일 뒤 일일 500건 상한으로 지우며 활성 구독은 일괄 만료하지 않는다.

## 10. 모바일 UI와 데이터 정확성

- iOS만 수정하고 끝내지 않는다. iPhone 17과 Galaxy Z Flip7의 portrait, PWA, 큰 글꼴, Flip flex mode를 함께 확인한다.
- 가로 스크롤, safe-area 과다 여백, hinge 부근 핵심 정보 배치, native date/time input 잘림을 확인한다.
- 주요 touch target은 최소 44×44 CSS px를 유지한다.
- 문서 `lang`은 선택 언어와 같아야 한다. Safari·Chrome 브라우저 탭의 확대를 유지하고, 모바일 홈 화면 앱에서만 뷰포트 배율을 1로 제한한다.
- modal sheet는 뒤 화면을 inert/aria-hidden 처리하고 keyboard focus를 내부에 가둔 뒤 닫을 때 이전 control로 복원한다.
- 빠른 기록이 사용자가 선택하지 않은 값이나 임의의 기본값을 저장하면 안 된다.
- 여러 의미를 공유하는 입력(예: 젖병 수유의 분유/유축 모유)은 저장 전에 명시적으로 선택할 수 있어야 한다. 타임라인·수정·분석·병원·revision·backup 화면은 같은 domain 값을 사용하고 화면마다 이름을 추측하지 않는다.
- 젖병 수유 소요 시간은 `feeding_details.duration_seconds`의 선택값으로 저장한다. `care_events.ended_at`이나 모유 segment를 재사용하지 않고, 미입력은 `null`, 입력은 1초~6시간으로 제한한다. 새 필드는 타임라인·수정·병원·revision·backup·문제값 확인 경로에서 같은 의미로 보존한다.
- 기록 작성자는 `care_events.created_by`를 기준으로 표시한다. 현재 로그인 사용자를 모든 과거 기록의 작성자로 간주하지 않으며, 작성자 UUID가 없으면 동기화 전 상태임을 명시한다.
- UI의 낙관적 표시와 실제 IndexedDB state가 달라지지 않게 한다.
- 화면 전환 시 새 화면은 맨 위에서 시작하고 iOS·Android 모두 document 너비를 넘지 않아야 한다.
- 분석과 병원 요약은 local snapshot의 순수 계산이어야 하며 render나 계산 결과가 sync 또는 원격 query를 일으키면 안 된다.
- native `datetime-local`은 `DateTimeLocalField` 공통 컴포넌트로만 렌더링한다. 새 화면에서 raw input 구조를 복사하지 않는다.
- 기록 sheet를 열 때는 공통 `useEntrySheetBehavior`로 document와 app screen의 배경 scroll을 함께 잠그고, 닫을 때 이전 위치를 복원한다. 개별 sheet에서 body lock이나 고정 keyboard offset을 복제하지 않는다.
- 숫자 입력을 가진 복합 sheet는 열자마자 입력창에 `autoFocus`하지 않는다. 사용자가 입력을 선택했을 때 `visualViewport` 기준으로 활성 control을 키보드 위에 유지한다.
- 분석 계산 결과는 표시용 view model을 거친다. `baselineSampleCount` 같은 내부 값과 `n=0` 같은 통계 표기를 화면 component에서 직접 조합하지 않는다.
- 개인 비교 숫자는 사용 가능한 이전 구간 3개부터 표시하되 큰 차이 안내는 5개가 모두 있고 현재 값이 과거 전체 범위와 지표별 절대·상대 기준을 함께 벗어날 때만 표시한다. 작은 표본의 중앙값 대비 변화율만으로 안내하지 않는다.
- 분석 그래프의 범위 전환, 점 선택, tooltip, 현재 시각 갱신은 읽기 전용 UI 상태다. `useEffect`에서 mutation enqueue, sync pass, remote query 또는 Realtime subscription을 호출하지 않는다.
- `오늘 / 최근 24시간 / 7일`의 분석 그래프는 같은 immutable local snapshot에서 계산한다. 차트별 데이터 fetch나 차트 파생값의 IndexedDB·Supabase 저장을 추가하지 않는다.
- 오늘·7일 경계는 공통 `Asia/Tokyo` calendar helper를 사용하고 component 안에서 `Date` 문자열 비교나 임의 자정 계산을 복제하지 않는다.
- 7일 차트는 최대 7개 달력 bucket만 만든다. 원자료를 삭제·합치거나 동기화 batch 상한을 변경하지 않는다.
- 체중 그래프를 제공할 경우 같은 로컬 스냅샷을 사용하고 `전체`의 기록이 많아지면 표시용 downsampling만 적용한다. Y축은 최소 500g 표시 폭과 100g 눈금을 기본으로 하고 눈금 수를 8개 이하로 제한한다. 작은 차이를 성장 판정처럼 과장하지 않는다. 범위 밖의 로컬 legacy 값은 차트에서 제외하되 사용자가 수정·삭제할 수 있는 경로를 유지한다.
- 기록 누락 표시는 토글 당시의 직전 24시간을 `care_events.occurredAt`과 `endedAt`에 고정해 저장한다. 활성 상태를 현재 시각까지 계속 늘리거나 render·timer로 갱신하지 않는다.
- 기록 누락 표시는 기존 observation event 한 건과 mutation 한 건을 사용한다. 이를 위해 별도 remote query, sync trigger, 반복 mutation 또는 새 RPC를 추가하지 않는다.
- 종료 시각이 없는 기존 기록 누락 event는 저장 시점 직전 24시간으로 읽되, 새 기록은 반드시 명시적 시작·종료 시각을 저장한다.
- UI 변경은 [`release-checklist-ko.md`](release-checklist-ko.md)에 따라 전체 앱이 아니라 변경 화면과 영향받는 기기·언어·theme만 실기기 확인한다.

모바일 UI 필수 자동 회귀 테스트:

- iPhone 크기의 WebKit과 Flip 접힘 크기의 Chromium 모두 document 너비를 넘지 않음
- 수면을 포함한 수정 sheet의 native 날짜·시간 입력이 viewport 안에 있고 최소 높이 44 CSS px 유지
- 기록 sheet가 열린 동안 뒤 화면 scroll이 잠기고 닫은 뒤 원래 위치로 복원되며, `다른 기록`의 숫자 키보드가 자동으로 열리지 않음
- 체중·체온·특이사항의 과거 시·분이 저장 시 UTC instant로 변환되고 타임라인의 현지 날짜·시각에 반영됨
- 타임라인의 6종 필터가 각 event type만 표시하고 344 CSS px에서 전체 page 가로 overflow를 만들지 않음
- 타임라인의 오늘·어제 구분이 현지 calendar date 기준으로 동작
- 타임라인은 최근 7일만 먼저 렌더링하고 `이전 7일 더 보기`마다 정확히 7일씩 확장하며, 숨긴 기록을 로컬·서버에서 삭제하지 않음
- 분석 준비 상태에 `n=0`을 노출하지 않고 최근 24시간이 rolling window임을 명시
- 기록 누락 표시 전에는 적용 효과를 설명하고, 표시 후에는 고정된 기간·수치 불변·취소 동작을 명시
- 더보기에서 `AI에게 묻기`와 `병원에 보여주기`를 숨기고 패키지 버전을 표시
- 병원 모드 제공 재개 시 현재 분에 방금 저장한 기록도 요약·시간순 기록에 즉시 포함
- 한국어 밝은 화면과 일본어 어두운 화면 조합을 최소 포함
- 보안 header의 CSP frame/object 차단, MIME sniffing 차단과 외부 font 요청 부재
- modal sheet에서 Tab/Shift+Tab이 뒤 화면으로 빠지지 않고 닫을 때 focus가 복원됨
- 900px 이상 데스크톱에서 긴 화면의 내부 `scrollTop`이 실제로 증가하고 마지막 콘텐츠까지 접근 가능함

## 11. 변경별 필수 검증

### 검수 콘텐츠

- 성장·놀이 화면 render, 시기 전환, 출처 link 표시는 Supabase query, IndexedDB write, local mutation, sync trigger를 만들지 않는다.
- 모든 콘텐츠는 고유 ID, 적용 시기, content version, 한 개 이상의 출처, 출처 확인일, 다음 검토일을 가진다.
- 성장·놀이 시기마다 검수된 팁 4건을 유지한다.
- 적용 시기 밖의 팁을 현재 월령 추천처럼 표시하지 않는다.
- 엎드려 놀기 콘텐츠는 깨어 있음, 지속 관찰, 바로 눕혀 자기, 특별한 건강상황의 의료진 상담 문구를 한국어·일본어 모두 포함한다.
- 숨김 외의 사용자 반응, 완료, 점수, 발달 판정 상태를 기록 데이터에 추가하지 않는다.
- 콘텐츠 source 또는 구조를 변경하면 unit test와 iPhone WebKit·Flip Chromium overflow test를 함께 실행한다.

### 홈 복장 추천

- 거실·침실 온도는 명시적으로 조절할 때만 기기별 선호 값에 저장한다. 복장과 날씨는 기록, IndexedDB, Supabase, mutation, sync, 백업과 연결하지 않는다.
- 외부 날씨와 지역명 조회는 사용자가 시작한다. Open-Meteo 두 호스트와 Photon의 `photon.komoot.io`만 허용한다. 한 번에 한 조회 동작을 실행하고, 현재 위치에 한해 예보 한 건과 최대 2.5초의 지역명 조회 한 건을 병렬로 요청한다. 원본 좌표와 아이 데이터는 외부로 전송하지 않는다.
- 1세 미만 수면 결과에는 이불·담요·속싸개를 넣지 않는다. 월령 경계, 날씨 만료, 위치 거절과 지역 선택 및 모바일 가로 overflow를 검증한다.
- 체감 후기는 family scope·아이·탭별 기기 저장소에 보관한다. 현재 날짜를 포함한 최근 7일의 최대 5건만 판단에 사용한다. 저장은 사용자 동작으로 시작하며, 동의할 때 최신 후기를 다시 읽고 월령·기온·유효한 예보 조건을 재확인한다. 조정은 허용된 조건과 품목 한 벌에만 적용하며 침구·날씨 소품은 바꾸지 않는다. 가족 scope 로그아웃 정리 시 해당 scope의 후기·조정을 제거한다.

### AI 기능

- AI thread의 사용자·가족·scope·baby binding은 생성 후 변경하지 않는다. client가 보낸 가족·아이 ID를 권한 근거로 사용하지 않는다.
- 사용자가 정한 대화 제목은 표시용 metadata일 뿐이다. 제목을 AI prompt·fact·권한 판단에 사용하지 않고, 제목 수정은 현재 소유자와 membership을 재검증하는 server-only 경로로만 처리한다.
- thread·message·turn fact를 읽을 때마다 현재 인증 사용자, 가족 membership과 CHILD의 아이 접근 권한을 다시 확인한다.
- 한 CHILD turn의 건강 기록은 단일 transaction/RPC에서 한 번만 읽고 immutable fact bundle로 고정한다. 모델의 추가 tool 호출, 재시도나 화면 재렌더가 Supabase 기록 조회를 반복해서는 안 된다.
- `client_turn_id`, 동시 turn lock, provider timeout, 사용자·가족별 사용량과 비용 상한 없이 실제 provider를 활성화하지 않는다.
- 초기 상한은 질문 1,500자, 최근 완료 8 turn 또는 8,000 input token, 표시 답변 600 token, planner/answer/전체 timeout 10/30/40초, 사용자 15 turn/현지일, 가족 25 turn/현지일, 동시 실행 사용자 1·가족 2다. client가 이 값을 늘릴 수 없어야 한다.
- 첫 provider는 OpenAI Responses API foreground + `store:false`, planner는 `gpt-5.6-luna`, 답변은 `gpt-5.6-terra` `medium` 후보다. provider-managed conversation state·background mode·browser SDK 호출은 금지한다.
- 모델 조합은 한국어·일본어 30~50건 eval을 통과해야 실제 provider를 사용할 수 있다. 의료 검수 전 부모 2인 beta 예외는 [`ADR 0022`](../decisions/0022-family-beta-ai-activation-without-medical-review.md)의 고정 경고·재동의·비공개 membership·비용 차단 경계를 모두 지켜야 하며 증상별 Safety Card를 활성화하면 안 된다.
- 월 5·10달러 알림, application 15달러 AI kill과 provider project 20달러 hard spend limit을 우회하거나 기록·동기화까지 함께 중단시키면 회귀다.
- 가족 beta에는 AI field application-level 암호화를 추가하지 않는다. 이 결정을 일반적인 암호화 불필요로 확대하지 말고 공개 서비스·사용자 확대·AI export·보관 연장·provider 변경 시 [`ADR 0019`](../decisions/0019-ai-provider-security-safety-and-cost-boundary.md)에 따라 재검토한다.
- provider SDK는 공통 server adapter 한 곳에서만 호출한다. browser bundle에 provider secret을 넣거나 component에서 직접 호출하지 않는다.
- prompt·응답 원문·건강 기록 fact bundle·email·token은 production log, analytics와 error tracker에 남기지 않는다.
- AI provider 실패·timeout·rate limit은 AI turn 안에서 종료한다. IndexedDB mutation, sync queue, snapshot pull, Supabase sync retry를 유발하면 회귀다.
- server-side feature flag와 kill switch는 AI 신규 turn만 차단해야 하며 홈·기록·동기화·backup은 계속 동작해야 한다.
- API는 feature flag와 허용 provider(`mock | openai`)를 모두 명시해야만 열리는 fail-closed 상태여야 한다. 신규 turn은 별도 new-turn flag가 켜져야 하며 환경 변수가 없거나 provider 값이 다르면 인증·DB 접근 전에 종료한다. `openai`는 server-only API key가 없으면 provider 호출 없이 종료한다.
- 같은 `client_turn_id`를 다시 받아 `created=false`인 경우 planner, fact builder와 provider를 다시 호출하지 않는다. provider·plan·DB 실패를 자동 재시도하거나 다른 scope 답변으로 fallback하지 않는다.
- `CONTEXT_READY → GENERATING → COMPLETED`와 assistant message 저장은 service-only bounded RPC를 사용한다. 완료 응답은 assistant message와 terminal 상태가 같은 transaction에서 저장되어야 하며 실패·취소 turn에는 부분 assistant text를 남기지 않는다.
- assistant의 숫자 문장은 같은 immutable snapshot 안의 실제 `fact_id`와 연결돼야 한다. 존재하지 않는 fact, 답변에 없는 인용문, GENERAL 답변의 앱 기록 fact 연결 또는 연결 없는 숫자 문장은 저장 전에 fail-closed한다.
- 사용자 전체 AI 대화 삭제는 현재 로그인 사용자의 `ai_threads`만 cascade 삭제한다. 아이 기록, 사용자 동의와 다른 부모의 thread를 삭제하거나 자동 재시도하면 회귀다.
- AI mutation API는 JSON content type, 실제 body byte 상한과 same-origin `Origin`/`Sec-Fetch-Site`를 확인한다. API 오류에는 DB/provider 원문, prompt, fact payload와 stack을 포함하지 않는다.
- `FactRequestPlan`은 exact-shape allowlist로 검증한다. 아이·가족 ID, 자유 filter·SQL·table 이름, 중복 enum, 상한을 넘는 timeline을 허용하거나 validation 실패를 광범위 조회로 fallback하면 회귀다.
- fact builder는 현재 사용자·membership·CHILD binding을 재확인한 뒤 하나의 statement snapshot에서 한 번만 기록을 읽는다. 같은 turn 재호출은 저장된 immutable bundle을 반환해야 하며 기록 수정·plan 변경을 이유로 다시 집계하면 안 된다.
- 초기 fact bundle에는 자유 메모, 아이 이름·정확한 생년월일, 작성자·기기 ID를 넣지 않는다. `recorded_count=0`을 실제 행동 0회 또는 증상 없음으로 표현하지 않는다.
- 실제 가족 기록을 외부 provider에 전송하기 전 [`v0.4 AI 구현 계약`](../product/v0.4-ai-implementation-contract-ko.md)의 activation gate를 모두 확인한다.
- AI schema·RLS·service RPC를 변경하면 [`ai_foundation.test.sql`](../../supabase/tests/ai_foundation.test.sql)의 부모 격리, 현재 membership 철회, 불변 binding, idempotency, 동시/일일 상한과 bounded cleanup 검사, [`ai_turn_fact_bundle.test.sql`](../../supabase/tests/ai_turn_fact_bundle.test.sql)의 plan 차단·단일 snapshot·민감 field 제외 검사 및 [`ai_turn_lifecycle.test.sql`](../../supabase/tests/ai_turn_lifecycle.test.sql)의 service-only 전이·원자적 완료·부분 응답 차단 검사를 함께 갱신한다. 로컬 Supabase를 실행할 수 없으면 Database security CI가 통과하기 전 migration을 production에 적용하지 않는다.

### 모든 변경

```bash
npm run typecheck
npm run lint
npm test
npm run build
git diff --check
```

UI 또는 사용자 입력에 영향을 주는 변경은 추가로 실행한다.

```bash
npm run test:e2e
```

GitHub의 `Code quality`, `Database security`, `Mobile regressions`를 `main` 병합 승인 기준으로 유지한다. 현재 비공개 GitHub Free 저장소는 server-side required check를 제공하지 않으므로 `npm run hooks:install`로 활성화한 pre-push hook이 `main` 직접 push 전에 code/UI 검사를 실행하고 DB 변경은 push 전에 `npm run db:test`를 별도 실행해야 한다. PR은 세 GitHub 검사 성공을 확인한 뒤 병합한다. GitHub Pro로 전환하거나 저장소를 공개할 때 세 검사를 branch protection의 required check로 즉시 승격한다.

### Supabase schema/RPC/RLS 변경

```bash
npm run db:test
```

추가로 migration 목록, remote 적용 대상 project, statement/lock timeout 유지 여부를 확인한다. `last_edit_wins_smoke.sql`의 applied/stale/duplicate/idempotency 검증을 통과해야 한다.

### 동기화 변경 승인 기준

- conflict/stale/duplicate가 두 번째 RPC를 만들지 않음
- 두 탭과 PWA가 동시에 열려도 context별 무한 요청이 없음
- 한 pass가 25 entity를 넘지 않음
- hidden 상태 polling 없음
- 503/timeout에서 30초~30분 backoff가 유지됨
- pull이 mutation을 생성하지 않음
- pending row 때문에 cursor가 원격 변경을 영구히 건너뛰지 않음
- 영구 validation 오류 entity의 RPC 호출은 0회이고 같은 pass의 정상 entity는 처리됨
- 문제값 수정 뒤 확인 목록은 즉시 사라지고 기존 격리 mutation은 다음 bounded sync 한 번으로 정리됨

### 수유 타이머 변경 승인 기준

- 빠른 연속 입력 순서 회귀 테스트 통과
- 종료·pause·side 전환 후 열린 segment가 2개 이상 남지 않음
- 상대 기기 종료가 다음 foreground sync 뒤 local 화면에서도 종료됨
- 젖병의 선택 시간 기록이 모유 active timer·segment·wake lock 상태를 생성하거나 변경하지 않음

### 수유 알림 변경 승인 기준

- 서버에 동기화된 분류 가능 수유 중 아이별 최신 기록에 대해, 수유 시작 시각에 해당 아이의 가족 공유 간격을 더한 시각을 발송 기준으로 사용함. 미설정 유형에는 홈과 같은 기본 간격을 적용함
- 수유 간격의 아이·유형별 오프라인 변경도 기존 sync의 25개 처리 상한과 backoff에 따름. 다른 부모의 최신 값이나 기존 공유값을 오래된 수정·이전 설정 가져오기로 덮어쓰지 않으며, 원격 값을 받는 경로는 새 수정 요청을 만들지 않음
- 선택된 최신 수유가 직수이면 발송 기준 전에 종료되어야 함. 대상 선점은 발송 기준부터 1시간 미만의 후보 창에서만 가능함
- 같은 기기·수유 기록 조합이 두 번 선점되지 않음
- 권한 요청은 사용자 switch 동작에서만 발생하고 로그아웃 시 구독 해제를 시도함
- push endpoint table이 browser role에 노출되지 않고 14일 bounded cleanup이 유지됨

## 12. production 배포 점검

1. 배포 commit과 포함 파일을 확인하고 unrelated dirty file을 제외한다.
2. 전체 자동 검증과 필요한 DB test를 통과한다.
3. migration은 app 배포와의 전후 호환 순서를 확인한 뒤 적용한다.
4. Vercel 배포 성공과 Supabase Auth/Data health를 확인한다.
5. production에서 요청 횟수, pending 증가, CPU, error를 확인한다.
6. 동기화 변경은 한 기기에서 먼저 확인한 뒤 두 기기 동시 편집·종료를 확인한다.
7. 이상 시 client 배포를 먼저 멈추고 반복 요청을 차단한다. 데이터 export 전에는 project를 삭제하지 않는다.

## 13. 장애 대응 순서

Supabase CPU 급등 또는 health check 실패 시:

1. Vercel deployment를 pause하거나 문제 client의 자동 요청을 차단해 추가 부하를 멈춘다.
2. 새로고침 반복, 수동 sync 반복, 무제한 health check를 하지 않는다.
3. 마지막 정상 commit과 요청 증가를 만든 trigger/RPC를 특정한다.
4. 각 기기의 IndexedDB 암호화 백업을 확보하고 복호화 가능 여부를 확인한다.
5. project pause/resume 같은 복구는 backup 후 한 번 시도하고 상태 변화를 기다린다.
6. 복구되지 않아도 즉시 project를 삭제하지 않는다. SQL export와 Auth/family 연결 정보를 먼저 보존한다.
7. 새 project 이행 시 migration, RLS, SMTP, URL, Vercel environment, owner/parent 초대를 순서대로 복구한다.
8. 사고 원인에 대한 자동 회귀 테스트와 이 문서의 새 금지 조건을 추가한 뒤 재배포한다.

## 14. 현재 남은 안전 부채

다음은 production 장애가 확인된 항목은 아니지만, 확장 전에 반드시 해소하거나 상한을 더 명확히 해야 한다.

- app shell과 secret이 설정된 Supabase Auth/Data health는 6시간 간격으로 확인한다. production 요청량·RPC 오류·DB CPU 자동 경보는 아직 없으므로 동기화 변경 배포 직후 dashboard를 수동 확인하고 공개 서비스 전에는 민감정보 없는 provider-side 경보가 필요하다.

이 항목은 [`roadmap-ko.md`](../product/roadmap-ko.md)의 v0.1 안정화 범위에서 추적한다.

## 관련 결정

- [ADR 0002 — 로컬 기록 코어](../decisions/0002-local-record-core-schema-v1.md)
- [ADR 0004 — 인증과 동기화 경계](../decisions/0004-supabase-auth-and-sync-boundary.md)
- [ADR 0005 — LWW와 집계 기준](../decisions/0005-last-edit-wins-and-summary-windows.md)
- [ADR 0006 — foreground 동기화](../decisions/0006-foreground-sync-and-legacy-timestamp-repair.md)
- [ADR 0007 — 수유 타이머 명령 직렬화](../decisions/0007-serialized-feeding-timer-actions.md)
- [ADR 0008 — 여러 기기 백업 병합](../decisions/0008-multi-device-backup-merge.md)
- [ADR 0009 — legacy release와 복원 sync 상한](../decisions/0009-bounded-legacy-release-and-restore-sync.md)
- [ADR 0010 — 수동 service worker update](../decisions/0010-passive-service-worker-updates.md)
- [ADR 0011 — 기기 설정과 제한된 revision 복구](../decisions/0011-device-preferences-and-bounded-revision-recovery.md)
- [ADR 0012 — v0.2 관찰 기록과 bounded sync wrapper](../decisions/0012-v02-observational-events-and-bounded-sync-wrapper.md)
- [ADR 0017 — 기록 작성자와 젖병 수유 내용 구분](../decisions/0017-record-author-attribution-and-bottle-content.md)
