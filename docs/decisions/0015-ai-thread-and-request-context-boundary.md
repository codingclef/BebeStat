# ADR 0015: AI thread와 아이 기록 조회 문맥을 불변으로 분리한다

- 상태: Accepted
- 날짜: 2026-08-30
- 최근 보강일: 2026-08-31
- 관련 범위: v0.4 AI 대화

## 배경

육아 질문은 일반 정보와 특정 아이 상황을 함께 포함하는 경우가 많다. 질문 주제로 모드를 자동 분류하면 사용자가 동의하지 않은 HARUWA 기록을 조회하거나, 일반 대화의 문맥과 다른 아이의 기록이 섞일 수 있다.

모델이 `baby_id`를 tool argument로 선택하고 서버가 사후 검증하는 구조도 구현 가능하지만, prompt injection과 잘못된 tool call이 권한 경계까지 도달한다. 또한 서버리스 환경에서 변경 가능한 서버 메모리 session에 AI 문맥을 유지하면 요청 간 문맥 혼합 위험이 있다.

## 결정

1. AI 모드는 질문 주제가 아니라 `GENERAL`과 `CHILD`의 HARUWA 저장 기록 조회 범위로 나눈다.
2. thread는 `thread_id`, 사용자, 가족, scope와 선택 아이를 가지며 생성 후 사용자, 가족, scope와 아이를 변경하지 않는다. `GENERAL`은 `baby_id = null`, `CHILD`는 정확히 하나의 `baby_id`를 가진다. CHILD의 아이는 같은 thread의 가족에 속해야 한다.
3. GENERAL에서 CHILD로 바꾸거나 아이를 바꾸면 기존 thread를 수정하지 않고 같은 불변 범위의 기존 thread를 열거나 다른 thread를 만든다. 이전 대화 전체, tool 결과와 자동 summary를 복사하지 않는다.
4. 서버는 매 요청마다 인증 사용자와 thread 소유자가 같은지, 현재 가족 membership과 아이 접근 권한이 유효한지 다시 확인한 뒤 요청 단위 `AIRequestContext`를 만든다. 이 검사는 아이 기록 tool뿐 아니라 thread, message, summary, turn fact 조회에도 적용한다. thread에 저장된 `family_id`와 `baby_id`는 현재 권한의 증명이 아니다. AI 문맥을 전역 프로세스 메모리나 client가 변경 가능한 상태에 신뢰 가능한 형태로 보관하지 않는다.
5. CHILD tool의 아이는 서버가 thread에서 bind한다. 모델에 노출되는 tool schema에는 `baby_id` 인자를 제공하지 않는다.
6. GENERAL thread에는 아이 기록 조회 tool을 제공하지 않는다. 사용자가 대화에 직접 입력한 사실은 `USER_PROVIDED`로 사용할 수 있지만 HARUWA 저장 기록과 구분한다.
7. 한 답변이 사용하는 기록과 파생값은 같은 DB snapshot과 `as_of`를 가진 turn facts로 고정한다. 모델의 순차적인 tool 호출마다 DB를 다시 조회하지 않는다. 서버는 허용된 fact plan을 한 번 검증하고 단일 transaction/RPC로 사실 묶음을 만든 뒤 같은 turn의 생성 단계에서는 그 불변 묶음만 사용한다.
8. 안전 안내가 필요한 질문은 모드 전환보다 검수된 versioned UI Safety Card를 우선 표시한다.
9. browser role과 일반 update 경로는 thread의 사용자·가족·scope·baby binding을 변경할 수 없다. DB의 nullability check, 아이와 가족의 관계 검증, server-only 생성 경로와 update 거부를 함께 사용한다.

## 결과

- 모델이나 prompt가 다른 아이 ID를 선택해 조회할 수 없다.
- 일반 대화, 다른 아이 대화와 compaction summary의 데이터가 현재 아이 문맥에 섞일 가능성이 줄어든다.
- mode·아이 전환에는 새 thread 생성 또는 전환과 필요한 질문 재확인이 필요하다.
- 서버는 매 요청의 인증·가족·아이 권한 검증과 turn snapshot 생성 비용을 부담한다.
- thread, message와 저장된 fact가 존재하는 것만으로 현재 열람 권한이 생기지 않는다. 가족에서 제거된 사용자는 즉시 접근할 수 없으며, 현재 권한이 복구된 경우에만 남아 있는 자신의 thread를 다시 열 수 있다.
- 여러 child fact가 필요한 turn도 원격 DB snapshot은 한 번만 만들기 때문에 모델의 추가 조회 자유도는 제한된다.
- 아이 비교가 필요하면 여러 아이를 허용하는 별도 scope와 권한 계약을 새 ADR로 설계해야 한다.
