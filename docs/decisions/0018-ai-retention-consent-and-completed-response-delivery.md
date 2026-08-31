# ADR 0018: AI 대화는 개별 동의·90일 보관·검증 완료 응답으로 시작한다

- 상태: Accepted
- 날짜: 2026-08-31
- 관련 범위: v0.4 AI 대화

## 배경

AI 대화에는 사용자가 직접 입력한 육아·건강 정보와 CHILD turn에서 계산한 아이 기록 fact가 포함될 수 있다. 보관과 삭제를 나중에 정하면 schema, 동의 화면, backup과 운영 절차를 다시 설계해야 한다. 또한 생성 중인 문장을 그대로 표시하면 safety·수치·evidence 검증 전에 잘못된 답변이 잠시 노출될 수 있다.

가족의 owner가 다른 부모의 AI 사용까지 대신 동의하게 하면 실제로 질문을 보내는 사용자와 동의 주체가 달라진다. 기존 건강 기록 backup에 AI 대화를 함께 넣으면 AI 삭제 후에도 기기 backup 파일에 대화가 남는 범위가 넓어진다.

## 결정

1. AI 사용 동의는 사용자별로 받는다. owner 또는 다른 부모의 동의를 복사하지 않는다.
2. 동의 record는 version, locale, 수락·철회 시각을 가지며 provider, 전송 데이터 범위 또는 보관 정책이 실질적으로 바뀌면 재동의한다.
3. application DB의 AI message, turn, fact snapshot과 관련 audit metadata는 생성 시점부터 90일 보관 후 함께 자동 삭제한다.
4. 사용자는 자신의 개별 thread와 자신의 모든 AI 대화를 삭제할 수 있다. archive는 삭제가 아니다.
5. 기존 `.haruwa-backup`과 초기 v0.4 내보내기에는 AI 대화를 포함하지 않는다.
6. GENERAL과 CHILD 모두 현재 thread의 bounded recent context만 사용하며 hidden long-term memory와 cross-thread summary를 만들지 않는다.
7. 초기 v0.4 답변은 비스트리밍으로 제공한다. safety와 evidence 검증을 통과해 `COMPLETED`가 된 assistant 답변만 한 번에 저장·표시한다.
8. safety 분류, 고정 Safety Card 선택 또는 evidence 검증이 실패하면 fail closed하며 생성 중 text를 표시·저장하지 않는다.
9. 취소는 client 표시와 application 저장을 중단하지만 이미 시작된 provider 처리나 비용이 즉시 중단된다고 보장하지 않는다.

## 결과

- 보관·삭제·동의 UI와 DB lifecycle을 구현 전에 고정할 수 있다.
- 한 부모의 동의 철회는 다른 부모의 AI 사용 동의에 영향을 주지 않는다.
- 기존 건강 기록 backup 복원으로 삭제한 AI 대화가 다시 나타나지 않는다.
- 사용자는 답변을 조금 더 기다리지만 검증 전 부분 문장이 노출되지 않는다.
- 오래된 message가 90일 동안 화면에 보이더라도 context 상한 밖이면 새 답변에는 사용되지 않을 수 있어 이를 UI에서 설명해야 한다.
- provider 자체 log의 보존·삭제 한계는 별도 provider 선택 gate와 사용자 고지로 남는다.
