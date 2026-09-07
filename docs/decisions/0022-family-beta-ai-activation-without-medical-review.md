# ADR 0022: 의료 검수 전 AI를 가족 2인 beta로 제한해 활성화한다

- 상태: Accepted for private family beta
- 날짜: 2026-09-07
- 대체 범위: ADR 0019의 `의료 검수 전 실제 provider production 활성화 금지`를 아래의 비공개 가족 beta에 한해 예외로 둔다

## 배경

Luna/Terra 합성 평가 44건, 권한·아이 격리, 최소 fact snapshot, 비용 상한과 OpenAI project hard limit은 준비됐다. 그러나 소아과 의료인의 Safety Card 검수는 당장 확보하기 어렵고 사용자는 초대된 부모 2명만 사용하는 beta에서 실제 AI를 사용하기로 결정했다.

검수되지 않은 증상 기준을 임시로 만들어 Safety Card가 준비된 것처럼 표시하는 것은 허용하지 않는다. 반대로 기록 기능과 분리된 기존 AI kill switch, 동의와 비용 경계를 유지한 채 일반 정보용 beta를 여는 것은 범위를 명확히 제한하면 가능하다.

## 결정

1. 실제 OpenAI provider는 공개 signup이 꺼지고 현재 가족 membership이 최대 2명으로 제한된 production 가족 beta에서만 활성화한다.
2. 부모별 동의 version을 `family-beta-v2`로 올려 질문과 필요한 최소 기록의 OpenAI 전송, HARUWA 90일 보관, provider abuse monitoring log 최대 30일 가능성과 의료적 한계를 다시 확인한다.
3. 모든 AI 화면에 `의료인 미검수 가족 베타` 고정 안내와 일본의 `119`, `#8000` 연락 경로를 표시한다. 이 안내는 증상을 분류하거나 진료 시급성을 판정하지 않는다.
4. 모델에는 진단·처방·진료 시급성 판정을 금지하고 의료 질문에는 일반 정보임을 밝히며 의료진 상담을 권하도록 지시한다. 검수되지 않은 수치 기준을 만들지 않는다.
5. `AI_SAFETY_CARD_REVIEW`는 `PENDING_MEDICAL_REVIEW`로 유지한다. 증상별 `EMERGENCY_119`, `PEDIATRIC_URGENT_8000`, `CLINIC_REVIEW` 자동 선택과 Safety Card는 활성화하지 않는다.
6. 기존 server-only feature flag, 신규 turn kill switch, 사용자·가족 일일 상한, 동시성 상한, application 월 15달러 kill과 OpenAI project 월 20달러 hard limit을 그대로 적용한다. AI 장애는 기록·IndexedDB·동기화에 영향을 주지 않는다.
7. 사용자 확대, 공개 signup 또는 의료적 행동 안내 활성화 전에는 ADR 0019의 의료 검수 조건을 다시 적용한다.

## 결과

- 가족은 실제 AI를 사용할 수 있지만 의료진이 검수한 기능으로 오인하지 않는다.
- 검수되지 않은 증상별 분류를 서둘러 구현하지 않는다.
- 두 부모 모두 새 동의를 해야 하며 동의하지 않으면 기록 기능만 계속 사용한다.
- 위험이 확인되면 신규 AI turn만 즉시 끄고 기존 기록 기능은 유지한다.

