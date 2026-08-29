# HARUWA v0.1 동결 사양

> 상태: v0.1 종료 시점의 동결 기록. 현재 production 기준은 [`current-v0.3-spec-ko.md`](current-v0.3-spec-ko.md)
> 확인일: 2026-08-29
> 확인 기준 commit: `97ba5f2`
> 배포: <https://haruwa.vercel.app>

이 문서는 v0.1 종료 시점의 구현을 보존한 역사 기록이다. 현재 앱의 동작을 판정할 때는 [`current-v0.3-spec-ko.md`](current-v0.3-spec-ko.md)를 사용한다. 장래 계획은 [`roadmap-ko.md`](roadmap-ko.md), 설계 배경은 [`newborn-health-product-technical-design-ko.md`](newborn-health-product-technical-design-ko.md)를 따른다.

## 1. 제공 범위

- 일본에서 생활하는 한국인 부모 2명의 비공개 가족용 beta
- 주요 실사용 기기: iPhone 17 Safari 설치형 PWA, Galaxy Z Flip7 Chrome 설치형 PWA
- Next.js PWA를 Vercel에 배포하고 Tokyo region Supabase를 원격 저장소로 사용
- 첫 사용은 한국어이며 한국어·일본어 선택을 기기별로 저장
- 화면 테마는 기기 시스템 설정을 기본으로 따르며 `시스템 / 밝게 / 어둡게` 선택을 기기별로 저장
- 하단 메뉴는 `홈 / 기록 / 설정` 3개

아직 공개 서비스가 아니며 의료 판단, 정상·비정상 판정, 병원 모드, AI 상담은 제공하지 않는다.

## 2. 로그인과 가족

- 이메일 6자리 OTP로 로그인하며 Supabase session을 유지한다.
- 공개 signup은 막고 허용된 owner 또는 유효한 초대 대상만 새 Auth 계정을 만들 수 있다.
- owner는 상대 이메일을 지정해 1시간 동안 유효한 일회용 초대 code를 만든다.
- 초대 이메일과 실제 로그인 이메일이 같아야 같은 family에 합류한다.
- 역할은 `owner`와 `parent` 두 가지다.
- 두 역할 모두 기록 조회·생성·수정·삭제가 가능하다.
- owner만 두 번째 부모 초대와 아이 archive를 할 수 있다.
- owner 소유권 이전과 자동 계정 복구는 아직 제공하지 않는다.

## 3. 아이

- 한 family에 여러 아이를 등록하고 active baby를 전환할 수 있다.
- 출생일은 필수, 표시 이름과 출생 시각은 선택이다.
- 아이별 기록과 활성 수유 타이머를 분리한다.
- owner는 마지막 아이가 아니고 진행 중인 수유가 없으며 생성 mutation이 정리된 아이만 목록에서 archive할 수 있다.
- 아이를 archive해도 연결된 기록은 삭제하지 않는다.

## 4. 기록

### 모유

- 시작 전에 왼쪽/오른쪽을 반드시 선택하고 선택한 쪽으로 타이머를 시작한다.
- 좌우 수유를 하나의 수유 event 안에 timestamp segment로 저장한다.
- 수유 중 반대쪽을 누르면 현재 segment를 닫고 반대쪽 segment를 바로 시작한다.
- 일시정지 중 반대쪽을 누르면 방향 전환과 재시작을 한 transaction으로 처리한다.
- 일시정지 중 이미 선택된 같은 쪽을 누르면 일시정지를 유지한다.
- 방향 전환·일시정지·계속·종료 명령은 같은 event 안에서 호출 순서대로 직렬 처리한다.
- 화면이 visible이고 수유가 실행 중이면 Screen Wake Lock을 요청한다. 플랫폼이 거부해도 timestamp 기준 계산은 유지된다.
- 실제 수유 합계가 30분에 도달하면 한 번 확인하고 자동 종료하지 않는다. pause 시간은 합계에서 제외한다.
- 종료 후 발생 시각, 각 segment의 좌우·분·초, 구간 추가·삭제와 메모를 수정할 수 있다.

### 분유

- 빠른 선택 또는 직접 입력으로 실제 섭취량을 기록한다.
- `0ml`와 `양 모름`을 구분한다.
- 명시적으로 양을 선택하거나 `양 모름`을 선택하기 전에는 기록을 생성하지 않는다.

### 기저귀

- 소변 또는 대변을 한 번 눌러 즉시 기록한다.
- 완료 안내에서 반대 항목을 추가하면 새 event가 아니라 같은 기저귀 event에 함께 저장한다.
- 소변 양과 대변 양을 분리한다.
- 대변 색상과 상태를 구조화된 code로 저장한다.
- 저장된 값에 대한 의료 판정은 하지 않는다.

## 5. 홈과 타임라인

- 홈 기본 집계는 기기 현지 시각의 `오늘 00:00~현재`다.
- `최근 24시간`으로 전환할 수 있고 마지막 선택은 기기에 저장한다.
- 집계 항목은 수유 횟수, 소변 횟수, 대변 횟수다.
- 홈에서 최근 기록 3개와 진행 중 수유 banner를 표시한다.
- 타임라인은 전체·수유·기저귀 필터를 제공한다.
- 기록의 아이, 발생 시각, 상세값, 메모를 수정할 수 있다.
- 기록 삭제는 soft delete이며 8초 안내에서 실행 취소할 수 있다.

## 6. 로컬 저장과 가족 동기화

- UI의 원본은 Dexie/IndexedDB다. 기록은 네트워크보다 먼저 로컬 transaction으로 완료한다.
- Supabase는 가족 공유와 원격 복구를 위한 원격 원본이다.
- 로컬 event 변경과 sync mutation은 같은 transaction에 저장한다.
- 동기화는 앱 시작, 온라인 복귀, visible 복귀, 로컬 변경, 수동 요청에서 실행한다.
- 앱이 visible인 동안 30초마다 저부하 증분 동기화를 확인하고 hidden 상태에서는 polling하지 않는다.
- 다른 부모가 수유를 종료하면 열린 상대 기기에도 통상 30초 이내 반영한다.
- 서로 다른 event ID는 모두 보존한다. 같은 ID는 서버 시각으로 보정한 실제 수정 시각 우선으로 수렴한다.
- 같은 시각이면 mutation UUID를 tie-breaker로 사용한다.
- `APPLIED`, `STALE_IGNORED`, `DUPLICATE`는 모두 정상 종료이며 다시 보내지 않는다.
- 예전 server의 version conflict는 한 번 격리하고 같은 mutation을 무한 재시도하지 않는다.
- 격리된 legacy conflict의 migration 재전송도 conflict ID별 한 번만 허용하며, 구형 server가 다시 거부해도 새 conflict를 만들어 반복하지 않는다.
- 설정에서 사용자가 직접 열 때만 최근 30일의 care event 수정 이력을 최대 30건 읽는다. 자동 polling이나 render 기반 재조회는 하지 않는다.
- 보관된 이전 값을 복원하면 soft delete 복구를 포함해 로컬 transaction 한 번과 sync mutation 한 건으로 새 수정이 생성된다.
- 일반 사용자에게 raw JSON이나 건강 메모 전체를 그대로 노출하지 않고 기록 종류·시각·요약만 표시한다.
- 로그아웃할 때 pending mutation이 있으면 먼저 동기화해야 한다. 완료 후 해당 family의 로컬 건강 데이터를 삭제한다.

동기화 안전 상한은 [`implementation-guardrails-ko.md`](../engineering/implementation-guardrails-ko.md)의 필수 규칙을 따른다.

## 7. 백업과 복구

- Supabase 장애 중에도 `/rescue`에서 IndexedDB의 모든 scope를 읽어 암호화 백업을 만들 수 있다.
- 기본 파일은 비밀번호 기반 PBKDF2-SHA-256과 AES-256-GCM을 사용하는 `.haruwa-backup`이다.
- 로그인 session, Supabase key, SMTP secret은 백업하지 않는다.
- 빈 owner family에서 한 개 이상의 백업 파일을 기기 안에서 복호화하고 비교한 뒤 선택 복원할 수 있다.
- 예전 family ID와 sync 상태를 그대로 가져오지 않고 새 family scope의 `CREATE` mutation으로 재구성한다.
- 같은 UUID의 기록은 최신 version·수정 시각을 기준으로 하나만 남기고 최신 삭제 상태도 보존한다.
- UUID가 다른 유사 기록은 자동으로 지우지 않는다. 종류·구조화 값이 같고 발생 시각이 2분 이내인 후보만 표시하며, 각 후보를 한 건으로 합칠지 모두 유지할지 사용자가 직접 선택한다.
- 복원 직후에는 최대 25개 entity group을 한 번만 즉시 전송하고, 남은 queue는 화면이 보일 때 30초 간격으로 이어서 처리한다.
- 자세한 병합 기준은 [ADR 0008](../decisions/0008-multi-device-backup-merge.md)을 따른다.

## 8. PWA 업데이트와 상태 확인

- production에서는 최소 service worker를 등록해 앱 셸과 해시된 정적 asset만 Cache Storage에 보관한다.
- `/api` 응답, Supabase 응답, 건강 기록 JSON은 Cache Storage에 넣지 않는다. 건강 기록의 offline 원본은 IndexedDB다.
- service worker는 `skipWaiting`, 강제 새로고침, 자동 `update()`를 사용하지 않는다. 새 worker는 열려 있던 HARUWA 화면이 모두 닫힌 뒤 활성화된다.
- 설정의 동기화 상세에서 마지막 성공 시각, 대기 기록, 미해결 충돌, 연속 실패 횟수를 확인할 수 있다.

## 9. 현재 제한

- Supabase Realtime은 사용하지 않고 visible 30초 polling을 사용한다.
- 수면·체중·체온·개인 baseline·데이터 품질 표시는 없다.
- 병원용 일본어 화면, CSV/PDF 출력은 없다.
- 월령별 발달 팁과 AI 대화 화면은 없다.
- owner 소유권 이전과 아이 프로필 revision 복구 UI는 없다.
- 한국어/일본어와 화면 테마 선택은 기기에는 유지되지만 계정 설정으로 서버 동기화하지 않는다.
- 여러 기기에서 각각 시작한 서로 다른 수유 event는 자동으로 하나로 합치지 않는다.
