# BebeStat 제품 로드맵

> 갱신일: 2026-12-05
> 현재 production 사양: [`current-v0.3-spec-ko.md`](current-v0.3-spec-ko.md)

이 문서는 아직 제공하지 않는 기능만 관리한다. 구현과 production 배포가 끝난 기능은 현재 사양으로 옮긴다.

## v0.1 안정화

- 가족 dogfood에서 iPhone 17과 Galaxy Z Flip7 핵심 흐름 반복 검증
- 백업 checksum manifest와 대용량 복원 진행 재개
- owner 소유권 이전과 owner 계정 상실 시 지원 절차
- production app과 Supabase Auth/Data API의 6시간 가용성 검사는 적용 완료. 공개 제공 전에는 요청량·RPC 실패율·DB CPU 자동 경보를 추가

## v0.2 후속 안정화

- Realtime을 변경 알림으로 검토하되 누락 복구 pull은 유지
- Realtime 도입 뒤 30초 polling의 유지·완화·대체를 실제 부하로 결정
- 충분한 실제 기록이 모인 뒤 개인 baseline 문구와 지표별 기준을 재검토

## v0.3 후속 안정화

- 홈 복장 추천의 후속 실기기 점검에서 위치 허용·거절, 지역명과 직접 지역 선택, 오프라인 실내 카드, 후기·조정과 화면 밀도를 확인한다.
- 일본어·안전 문구의 추가 검수와 예정 검토일에 출처 재확인
- 분석 흐름과 주간 생활 패턴의 실제 기록 밀도와 표시 겹침을 가족 사용으로 점검
- 생후 12개월 이후 콘텐츠 범위 검토
- 재태기간을 실제로 입력할 필요가 확인되면 DB 변경 전 교정 연령 정책과 의료진 검수부터 확정
- 콘텐츠 규모와 갱신 빈도가 커질 때만 서명된 read-only 원격 manifest 또는 CMS 검토

## 아이 사진

- 아이 프로필에서 원형 사진을 설정하고 홈에서 표시한다. 기록과 분리하며 가족 소유자가 등록한 사진은 현재 가족 구성원에게 보인다. 기기 모드에서 등록한 사진은 그 기기에 보관한다.
- 제공 전 실제 Supabase 권한·파일 정리, iPhone과 Android의 사진 선택·확대, CI와 운영 배포를 확인한다. 활성화 절차는 [운영 runbook](../engineering/operations-runbook-ko.md#아이-사진-최초-설정)을 따른다.

## 병원 모드 재개

- `더보기 → 병원에 보여주기` 제공을 보류한다. 기존 화면은 24시간·48시간·7일 범위의 기록을 일본어 또는 한국어로 요약하고 CSV·PDF 출력을 지원한다. 자유 메모는 선택 시에만 포함한다.
- 재개 시 병원용 일본어 문구와 방금 저장한 기록의 반영 여부를 검토한다.

## v0.4 AI 대화

제공 상태: `더보기 → AI에게 묻기` 메뉴 제공을 보류하고 앱은 v0.3 계열을 유지한다. OpenAI Responses adapter, DB 비용 상한과 합성 평가 44건은 구현했다. 서버 플래그로 열 수 있는 미리보기와 가족 beta의 활성화 조건은 [현재 사양](current-v0.3-spec-ko.md#9-ai-메뉴-보류와-미리보기)과 [`ADR 0022`](../decisions/0022-family-beta-ai-activation-without-medical-review.md)를 따른다.

- ChatGPT와 유사한 일반 대화 화면
- 질문 주제가 아니라 개인 기록 사용 여부를 `일반 정보로 답변 / {아이 이름}에게 맞춰 답변`으로 명확히 선택
- 사용자별·아이별 대화와 tool 문맥을 분리하고 아이 전환 시 이전 아이의 문맥을 전달하지 않음
- thread의 scope·아이를 불변으로 두고, 모델이 아이 ID를 선택하지 못하는 요청 단위 서버 문맥 사용
- `오늘/최근/평소`를 서버 window와 한 turn의 동일 snapshot으로 계산하고 `기록 없음 ≠ 실제 없음`을 유지
- 기반 모델을 아이 기록으로 재학습하지 않고 질문마다 선택한 아이의 최신 최소 집계를 읽기 전용으로 조회
- 개인 기록 사용에 별도 동의하고 필요한 최소 집계만 전송
- 부모별 최초 개별 동의, application AI data 90일 보관, thread별·사용자 전체 삭제
- 기존 건강 기록 backup에는 AI 대화를 넣지 않고 초기에는 별도 AI 대화 내보내기를 제공하지 않음
- 현재 thread의 제한된 최근 문맥만 사용하며 숨겨진 장기 기억·cross-thread summary는 만들지 않음
- 초기 답변은 비스트리밍으로 제공하고 safety·evidence 검증 완료 후 한 번에 표시
- 첫 후보는 OpenAI Responses API `store:false`, Luna fact planning + Terra 최종 답변이며 한국어·일본어 eval 통과 후에만 실제 가족 기록으로 활성화
- 가족 beta에서는 AI field 추가 암호화를 넣지 않고 RLS·server-only 접근·최소 전송·90일 삭제를 우선하며 공개 서비스 전에 재검토
- 질문·문맥·출력·일일 turn·동시성 상한과 월 15달러 app kill/20달러 provider hard spend limit 적용
- 검수된 콘텐츠 검색과 답변 출처 표시
- AI는 읽기 전용이며 진단·처방·기록 자동 수정은 하지 않음
- 가족 beta에서는 의료인 미검수 고정 경고와 `119`·`#8000` 연락 경로를 항상 표시하며 진단·처방·시급성 판정을 하지 않음
- 공개 제공 전에는 긴급 가능 질문에 모드 선택이나 생성 답변보다 검수된 UI Safety Card를 우선 표시
- 일본 Safety Card의 증상 기준·우선순위·행동 문구는 소아과 의료인 검수 전 자동 선택·활성화 금지
- 안전성 평가와 대화 보존·삭제 정책
- 상세 설계: [`v0.4-ai-design-ko.md`](v0.4-ai-design-ko.md)
- 구현 계약: [`v0.4-ai-implementation-contract-ko.md`](v0.4-ai-implementation-contract-ko.md)
- 1단계 기반: thread·turn·message·fact snapshot·사용자별 동의 schema, 불변 제약, 현재 권한 RLS, idempotency, 사용자·가족별 동시/일일 상한과 bounded cleanup
- 2단계 기반: exact-shape fact plan validator와 단일 statement snapshot fact builder
- 3단계 기반: 기본 비활성 인증 API, 같은 origin mutation 방어, mock-only provider adapter, 비스트리밍 turn 상태 전이·오류 정리와 중복 provider 호출 차단
- 4단계 내부 UI: server flag가 명시된 테스트 환경의 `/ai-preview`에서 범위 선택, 사용자별 동의 안내, 대화 목록, 비스트리밍 완료 표시, 오류·근거 펼침을 fixture로 검증. 운영 내비게이션·기록 저장·동기화·AI API와 연결하지 않음
- 5단계 내부 mock 연결: 모든 AI flag가 켜진 내부 환경에서 로그인 사용자·아이 목록, 동의, thread·message 조회, 표시용 대화 제목 수정, mock turn, 기존 대화 이어가기·삭제를 인증 API에 연결. 운영 flag와 내비게이션은 계속 비활성
- 사용자 전체 AI 대화 삭제와 수치 문장별 immutable `fact_id` 검증·저장을 구현하고, 한국어·일본어 고정 eval 44건을 회귀 검사로 고정
- OpenAI Responses API `store:false` adapter는 Luna 계획·Terra 답변을 분리하고 구조화 출력, 입력·출력 상한, 실제 model·token·비용 검증을 적용하되 운영 route에는 연결하지 않음
- provider 호출 전 예상 비용을 원자적으로 예약하고 응답 후 실제 비용으로 정산하는 server-only 월별 원장을 추가. 월 5·10달러 표식과 15달러 신규 AI 호출 차단은 AI 경로에만 적용하며 대화 삭제로 비용 원장이 초기화되지 않음
- 실제 provider용 합성 평가 44건(Luna 20 + Terra 24)을 2026-09-07 Luna/Terra로 일괄 실행해 모두 통과. OpenAI 전용 project에 5·10달러 공식 이메일 알림과 20달러 hard limit을 설정했다.
- 가족 beta는 부모별 새 동의와 고정 의료 한계 안내 아래 실제 provider를 사용한다. 증상별 Safety Card와 공개 제공은 [`일본 Safety Card 검수 패키지`](v0.4-safety-card-review-package-ko.md)의 소아과 의료인 검수 전까지 계속 보류한다.

## 공개 제공 전

- 일본 APPI, 아동 데이터, 해외 이전, 소비자계약법과 프로그램 의료기기 해당성 검토
- 이용약관, 개인정보처리방침, 계정·가족 데이터 삭제 절차
- owner 본인 확인과 계정 복구 지원 절차
- 운영자 audit, incident response, 콘텐츠 회수 절차
- 자동 백업, 복구 훈련, 유료 hosting/SLA와 비용 검토
- Gmail 개인 SMTP에서 전용 domain·transactional email provider로 전환 검토
- 일본어 의료 문구의 의료인 검수
