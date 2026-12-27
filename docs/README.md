# BebeStat 문서 안내

이 디렉터리는 문서마다 역할을 분리한다. 계획과 현재 구현을 한 문서에 섞지 않는다.

## 기준 문서

| 문서 | 역할 | 갱신 시점 |
|---|---|---|
| [`product/current-v0.3-spec-ko.md`](product/current-v0.3-spec-ko.md) | 역사적 파일명을 유지하는 운영 앱의 현재 production 사양 | 사용자 동작, 권한, 데이터 규칙, 배포 상태가 바뀔 때 |
| [기능 지도](feature-map/INDEX.md) | 아이별 수유 간격 동기화의 구현 경로와 검증 범위 | 진입점, 저장·동기화 경로, 알림 조건이나 관련 테스트가 바뀔 때 |
| [`product/current-v0.2-spec-ko.md`](product/current-v0.2-spec-ko.md) | v0.2 종료 시점의 동결 기록. 현재 사양 판정에는 사용하지 않음 | 원칙적으로 갱신하지 않음 |
| [`product/current-v0.1-spec-ko.md`](product/current-v0.1-spec-ko.md) | v0.1 종료 시점의 동결 기록. 현재 사양 판정에는 사용하지 않음 | 원칙적으로 갱신하지 않음 |
| [`product/roadmap-ko.md`](product/roadmap-ko.md) | 아직 제공하지 않는 후속 버전 계획 | 우선순위나 버전 범위가 바뀔 때 |
| [`product/v0.4-ai-design-ko.md`](product/v0.4-ai-design-ko.md) | v0.4 AI의 데이터 범위, 아이별 문맥, 대화 UX와 구현 경계 | AI 모드, 개인 기록 사용, 아이 분리, 도구 범위나 보존 정책이 바뀔 때 |
| [`product/v0.4-ai-implementation-contract-ko.md`](product/v0.4-ai-implementation-contract-ko.md) | v0.4 AI의 schema·권한·요청 문맥·단일 snapshot·turn 상태와 activation gate | AI DB·API·권한·운영 상한이나 활성화 조건이 바뀔 때 |
| [`product/v0.4-safety-card-review-package-ko.md`](product/v0.4-safety-card-review-package-ko.md) | 일본 Safety Card의 공식 출처와 의료·언어 검수 체크리스트 | 공식 연락 정보, 안전 문구, 검수 상태나 콘텐츠 버전이 바뀔 때 |
| [`product/analysis-visualization-design-ko.md`](product/analysis-visualization-design-ko.md) | v0.3.4 분석·체중 그래프의 도입 설계와 당시 구현 경계 | 도입 설계의 적용 상태가 바뀔 때 |
| [`product/weekly-care-pattern-design-ko.md`](product/weekly-care-pattern-design-ko.md) | 7일 생활 패턴과 수면·수유 평균의 화면 및 집계 기준 | 차트, 날짜 상세, 기록 판정이나 주간 평균이 바뀔 때 |
| [`engineering/implementation-guardrails-ko.md`](engineering/implementation-guardrails-ko.md) | 구현 금지사항, 불변 조건, 회귀 테스트와 배포 점검 | 장애·근접 사고가 있었거나 안전 경계가 바뀔 때 |
| [`engineering/release-checklist-ko.md`](engineering/release-checklist-ko.md) | 변경 화면별 iPhone·Flip 실기기 확인 범위 | UI·입력·타이머 등 실제 기기 확인 범위가 바뀔 때 |
| [`engineering/operations-runbook-ko.md`](engineering/operations-runbook-ko.md) | 가족 beta의 가용성 확인, 백업, 배포와 장애 대응 순서 | 운영 검사·백업·배포 절차가 바뀔 때 |
| [`product/newborn-health-product-technical-design-ko.md`](product/newborn-health-product-technical-design-ko.md) | 초기 검토, 배경, 전체 구조와 장기 설계 참고 | 큰 설계 방향이 바뀔 때. 현재 구현 판정에는 사용하지 않음 |
| [`decisions/`](decisions) | 특정 결정을 내린 이유와 결과를 남기는 ADR | 되돌리기 어려운 제품·기술 결정을 할 때 새 ADR 추가 |

## 상태 표기 규칙

- **현재 제공**: production 배포와 `main`에 모두 포함되어 실제 사용 가능한 기능
- **개발 중**: 로컬 또는 branch에는 있지만 production 기준 사양이 아닌 기능
- **계획**: 설계만 존재하고 아직 사용자에게 제공하지 않는 기능

현재 사양 문서는 `main`의 production 배포를 기준으로 한다. 로컬의 커밋되지 않은 변경은 현재 사양에 포함하지 않는다.

## 변경 규칙

1. 사용자에게 보이는 동작이 바뀌면 코드와 같은 커밋에서 현재 사양을 갱신한다.
2. 기능을 미루거나 새 버전에 배정하면 로드맵을 갱신한다.
3. 데이터 모델, 동기화, 인증, 삭제, 백업처럼 되돌리기 어려운 결정은 ADR을 추가한다.
4. 장애가 발생하면 원인 설명만 남기지 않고 안전수칙과 자동 회귀 테스트를 함께 보강한다.
5. ADR은 결정 이력이므로 삭제하지 않는다. 결정을 바꾸면 새 ADR에서 이전 ADR의 대체 범위를 명시한다.
6. UI 변경은 공통 컴포넌트와 Playwright 검사를 우선 갱신하고, 실제 기기에서 바뀐 화면만 확인한다.

## 문서 영향 판단표

| 변경 종류 | 확인·갱신 대상 |
|---|---|
| 내부 refactor, test 정리, 동작이 같은 성능 개선 | 보통 문서 수정 없음. 안전 상한이나 운영 방식이 바뀌면 안전수칙 확인 |
| 화면 동작, 입력 규칙, 권한, 사용자에게 보이는 문구의 의미 변경 | 현재 v0.3 사양의 관련 절만 확인·갱신 |
| 기능 추가·삭제·출시 또는 버전 범위 변경 | 현재 사양과 로드맵의 해당 항목 |
| 실행 방법, 환경 변수, 배포 주소·운영 상태 변경 | `README.md`, 필요하면 현재 사양 |
| DB schema, 동기화, 인증, 삭제, 백업, 타이머 동시성 변경 | 구현 안전수칙과 관련 ADR. 사용자 동작도 바뀌면 현재 사양 추가 |
| 되돌리기 어렵거나 대안 사이의 중요한 결정 | 새 ADR. 기존 ADR은 삭제하지 않음 |
| 장애·데이터 손실·과부하·근접 사고 | 구현 안전수칙, 회귀 테스트, 필요하면 ADR과 로드맵의 안전 부채 |
| 오탈자, 스타일, 간격처럼 의미가 바뀌지 않는 수정 | 보통 문서 수정 없음 |

## 효율적인 확인 순서

1. 변경 요청과 `git diff`/대상 파일로 영향 범위를 먼저 정한다.
2. `rg`로 관련 기능명·결정·상한을 찾아 해당 문단과 관련 ADR만 읽는다.
3. 변경할 source와 직접 연관된 test만 먼저 확인한다.
4. 구현 후 사용자 동작, 데이터 계약, 운영 상한이 바뀌었는지 다시 판정한다.
5. 필요한 문서만 코드와 같은 commit에 포함하고, 최종 보고에 문서 갱신 여부를 적는다.

저장소 전체 문서와 모든 source를 처음부터 끝까지 읽는 것은 기본 절차가 아니다. 여러 subsystem의 계약이 동시에 바뀌거나, migration·보안 경계를 전면 검토하거나, 사용자가 전체 audit을 요청한 경우에만 범위를 넓힌다.
