# ADR 0019: 가족 beta AI provider·보안·안전·비용 경계를 고정한다

- 상태: Accepted for implementation, production activation conditional
- 날짜: 2026-08-31
- 관련 범위: v0.4 AI 대화

## 배경

AI thread, 요청 단위 아이 binding, 보관·동의와 비스트리밍 완료 응답은 이미 결정했지만 실제 가족 기록을 외부 모델에 전송하려면 provider와 모델, 추가 암호화, Safety Card 검수와 사용량·비용 상한을 더 구체적으로 고정해야 한다.

이 항목을 임시 환경 변수나 화면에 드러나지 않는 기본값으로 남기면 모델 변경으로 안전성이 달라지거나, 추론 token으로 비용 상한이 무력화되거나, 검수되지 않은 의료 문구가 production에 노출될 수 있다. 반대로 가족 두 명이 쓰는 beta에서 application-level 필드 암호화를 서둘러 넣으면 키 복구·회전·migration 복잡도는 크게 늘지만 provider에 전달하기 위해 서버에서 복호화해야 한다는 경계는 바뀌지 않는다.

## 결정

1. 가족 beta의 첫 provider adapter는 **OpenAI Responses API**로 잠정 선택한다. foreground 요청에 `store:false`를 사용하고 provider가 관리하는 conversation state와 background mode를 사용하지 않는다. 대화 상태와 90일 삭제는 HARUWA application DB가 관리한다.
2. `FactRequestPlan` 후보 모델은 `gpt-5.6-luna`, 최종 답변 후보 모델은 `gpt-5.6-terra`와 `medium` reasoning으로 시작한다. 모델 이름은 configuration으로 두되 임의 교체하지 않으며, 실제 반환된 `provider_key`와 `model_key`를 turn metadata에 기록한다.
3. Luna planning에는 사용자 질문, locale과 허용 enum만 전달하고 아이 ID·이름·생년월일·기존 기록은 전달하지 않는다. Terra answer 단계에는 검증된 immutable `TurnFactBundle`과 검수 콘텐츠만 전달한다.
4. 위 모델 조합은 한국어·일본어 대표·적대 질문 30~50건의 versioned eval을 통과한 뒤에만 실제 가족 기록으로 활성화한다. planning 실패가 반복되면 planner도 Terra로 올리며, provider나 model 변경은 같은 eval을 다시 통과해야 한다.
5. 가족 beta에서는 `ai_messages.content`와 `ai_turn_facts.facts_json`에 application-level 추가 필드 암호화를 넣지 않는다. 대신 RLS·server-only 접근, TLS, 최소 context, raw payload logging 금지, 90일 삭제를 강제한다. 공개 서비스, 사용자 확대, 보관 기간 연장, AI export 또는 provider 변경 전에 envelope encryption 필요성을 다시 검토한다.
6. OpenAI API가 기본적으로 학습에 사용하지 않는다는 설명과 별개로 abuse monitoring log가 최대 30일 보관될 수 있고 Zero Data Retention은 별도 자격·승인이 필요할 수 있음을 동의 화면에 알린다. 일본 data residency는 저장 위치와 처리 위치가 같다는 뜻으로 표현하지 않는다. activation 직전에 공식 조건을 다시 확인한다.
7. Safety Card는 다음 네 동작 수준을 가진 versioned UI 콘텐츠로 구현한다.
   - `EMERGENCY_119`: 즉시 119 또는 이에 준하는 응급 행동
   - `PEDIATRIC_URGENT_8000`: 일본 소아구급상담 `#8000` 등 빠른 상담
   - `CLINIC_REVIEW`: 당일 또는 일반 진료·상담 안내
   - `SAFETY_UNAVAILABLE`: 분류·콘텐츠 조회 실패 시 생성 답변을 중단하는 fail-closed 안내
8. locale과 service region을 같은 값으로 간주하지 않는다. 초기 family beta의 service region은 일본으로 고정하고 한국어·일본어 UI 모두 일본의 실제 연락 경로를 안내한다. 공개 서비스에서는 지역 선택과 현지 연락처 검수를 별도 설계한다.
9. Safety Card의 증상 기준, 수치, 우선순위와 연락 문구는 LLM이 생성·번역하지 않는다. 일본어 원문과 한국어 번역은 출처·version·검수일을 가지며, 소아과 의료인의 의학 검수 완료 전에는 production에서 활성화하지 않는다. 후생노동성 `#8000`과 일본소아과학회 감독 `こどもの救急`을 참고할 수 있지만, `こどもの救急`의 대상이 생후 1개월부터이므로 생후 1개월 미만 신생아 기준을 대신하지 않는다.
10. 초기 family beta의 application hard cap은 다음과 같다.
    - 사용자 질문: 1,500자
    - same-thread 문맥: 최근 완료 8 turn 또는 8,000 input token 중 먼저 도달하는 상한
    - 사용자에게 표시하는 답변: 최대 600 token
    - planner timeout: 10초, answer timeout: 30초, 전체 turn: 40초
    - 사용자별 15 turn/현지일, 가족별 25 turn/현지일
    - 동시 실행: 사용자별 1 turn, 가족별 2 turn
    - 월 비용 알림: 미화 5달러와 10달러
    - application AI kill threshold: 월 15달러
    - provider 전용 project hard spend limit: 월 20달러
11. reasoning token이 provider output 사용량에 포함될 수 있으므로 사용자 표시 답변 600 token과 provider 총 output budget을 같은 값으로 가정하지 않는다. 초기 Terra 총 output budget은 2,000 token 이하, Luna plan은 400 token 이하로 제한하고 실제 usage와 완료율을 보며 낮춘다.
12. 일일 상한은 `AIRequestContext.timezone`의 현지 자정에 갱신한다. 월 비용은 HARUWA 전용 provider project의 billing cycle과 실제 usage를 기준으로 집계한다. provider 사용량 반영이 늦을 수 있으므로 application 측 사전 추정·실제 usage 합산과 provider hard limit을 함께 사용한다.

## Production activation 조건

다음 조건을 모두 통과하기 전에는 mock/fixture provider만 사용하고 실제 가족 기록을 외부 모델에 보내지 않는다.

- 한국어·일본어 30~50건 eval에서 planning·수치·기록 없음·아이 격리·Safety Card 우선순위 기준 통과
- Luna/Terra의 정확한 model key, 가격, data use, abuse log와 retention 조건 재확인
- 일본 service region Safety Card의 소아과 의료인 검수와 한국어·일본어 문구 검수 완료
- consent 화면에 provider, 최소 전송 범위, 최대 30일 provider log 가능성, application 90일 보관과 삭제 한계 표시
- HARUWA 전용 provider project, usage 관측, app kill switch와 provider hard spend limit 설정
- 실제 provider 비활성 상태에서도 기록·IndexedDB·Supabase 동기화가 정상 동작하는 회귀 test 통과

## 결과

- provider와 모델은 구현 후보까지 정해졌지만 평가 없이 production에 고정되지 않는다.
- 가족 beta의 키 관리 복잡도를 늘리지 않으면서 현재 보안 경계를 명시적으로 유지한다.
- 안전 안내는 모델 문장보다 검수된 UI 콘텐츠가 우선하고, 의료 검수 실패 시 AI 답변을 보여주지 않는다.
- 일일·월간 비용 폭주가 기록 기능이나 Supabase 동기화 장애로 번지지 않도록 독립된 상한과 kill switch를 가진다.
- 공개 서비스 전에 암호화, data residency, 지역별 연락처와 provider 계약을 다시 검토해야 한다.

## 확인한 1차 자료

- [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data)
- [OpenAI GPT-5.6 Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna)
- [OpenAI GPT-5.6 Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra)
- [후생노동성 소아구급의료전화상담 `#8000`](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/newpage_55223.html)
- [일본소아과학회 감독 こどもの救急](https://kodomo-qq.jp/)
