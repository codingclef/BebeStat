# HARUWA 문서 안내

이 디렉터리는 문서마다 역할을 분리한다. 계획과 현재 구현을 한 문서에 섞지 않는다.

## 기준 문서

| 문서 | 역할 | 갱신 시점 |
|---|---|---|
| [`product/current-v0.1-spec-ko.md`](product/current-v0.1-spec-ko.md) | 운영 앱에서 지금 실제로 제공하는 사양 | 사용자 동작, 권한, 데이터 규칙, 배포 상태가 바뀔 때 |
| [`product/roadmap-ko.md`](product/roadmap-ko.md) | 아직 제공하지 않는 후속 버전 계획 | 우선순위나 버전 범위가 바뀔 때 |
| [`engineering/implementation-guardrails-ko.md`](engineering/implementation-guardrails-ko.md) | 구현 금지사항, 불변 조건, 회귀 테스트와 배포 점검 | 장애·근접 사고가 있었거나 안전 경계가 바뀔 때 |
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
