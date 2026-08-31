# HARUWA — 신생아 건강 기록·분석 앱 제품·기술 설계안

> 상태: **전체 설계·검토 이력 참고 문서**
> 기준일: 2026-08-25 (JST)  
> 대상: 부모 2명과 한 가족의 여러 아이를 지원하는 가족용 PWA  
> working name: **HARUWA** — 한국어 `하루와`, 일본어 `ハルワ`

> 현재 production 동작의 기준은 [`current-v0.3-spec-ko.md`](current-v0.3-spec-ko.md), 미구현 범위는 [`roadmap-ko.md`](roadmap-ko.md), 구현 금지사항과 회귀 기준은 [`../engineering/implementation-guardrails-ko.md`](../engineering/implementation-guardrails-ko.md)를 따른다. 이 문서에는 초기 검토와 장기 설계가 함께 남아 있으므로 현재 구현 여부를 단독으로 판정하는 데 사용하지 않는다.

## 0. 결론 요약

이 프로젝트의 방향은 타당하다. 다만 원안 전체를 한 번에 구현하면 가장 중요한 “새벽에 한 손으로 계속 기록할 수 있는가”를 검증하기 전에 동기화, 임상 reference, AI, PDF 같은 서로 다른 위험을 동시에 떠안게 된다.

권장 순서는 다음과 같다.

1. **v0.1 기록 코어**: 가족용 비공개 beta, 로그인, 가족/아기, 모유·분유·기저귀, 홈, 타임라인, 수정/삭제, 설치형 PWA, 로컬 우선 저장, 단순 24시간 지표, JSON backup/restore
2. **v0.2 이해와 공유**: 수면, 개인 baseline, 설명 가능한 insight, 체중·체온·특이사항, 병원 모드, CSV/PDF 내보내기
3. **v0.3 검수 콘텐츠와 임상 reference**: 출처·버전·적용 조건을 갖춘 reference engine, 월령별 발달·놀이 가이드와 임상 검토
4. **v0.4 AI**: 일반 정보와 선택한 아이 맞춤 답변의 HARUWA 기록 조회 범위를 구분한 대화형 화면, 비식별·최소 데이터, 읽기 전용 tool calling, 의료 안전 평가
5. **v0.5 이후**: 예방접종, 사진, 알림, 네이티브 앱

핵심 기술 결정은 다음과 같다.

- Next.js 16 계열 App Router + TypeScript + Tailwind CSS
- Supabase Auth/PostgreSQL/Realtime, 클라이언트 직접 CRUD는 RLS로 보호
- IndexedDB(Dexie)를 UI가 읽는 로컬 원본으로 사용하고 Supabase는 공유·복구용 원격 원본으로 사용
- iOS가 Background Sync API를 지원한다고 가정하지 않고, 앱 시작·포커스·온라인 복귀 시 동기화
- 이벤트 공통 테이블 + 타입별 1:1 상세 테이블
- 분석은 순수 TypeScript 함수와 명시적 metric semantics로 구현
- 임상 reference와 개인 baseline을 데이터·로직·UI에서 완전히 분리
- AI는 MVP 제외. 도입 시 무료 Gemini tier는 사용하지 않음
- 병원 모드를 AI보다 먼저 구현

이 앱이 보여주는 수치는 실제 생리 현상의 완전한 측정값이 아니라 **“앱에 기록된 횟수와 양”**이다. 모든 화면과 insight는 이 차이를 언어로 보존해야 한다.

---

## 1. 요구사항 비판적 검토

### 1.1 잘 잡힌 부분

- 일반 참고 정보, 우리 아기의 개인 패턴, 여러 변화의 동시 관찰을 분리한 점
- 계산 가능한 판단을 LLM에 맡기지 않는 점
- 홈은 오늘 자정 기준을 기본으로 하고 분석은 rolling 24시간을 유지해 날짜별 확인과 연속 관찰을 분리한 점
- 수유 시간과 실제 섭취량을 동일시하지 않는 점
- event 중심 도메인과 raw event 기반 초기 분석
- 한 손 사용, optimistic UI, undo, 백그라운드에서도 유지되는 timestamp 기반 타이머
- 의료진용 화면에서 AI 설명보다 raw data와 객관 수치를 우선한 점

### 1.2 반드시 고칠 부분

| 문제 | 위험 | 권장 변경 |
|---|---|---|
| 첫 범위가 너무 넓음 | 기록 UX가 검증되기 전에 기반 기능이 과도해짐 | v0.1을 4종 기록과 타임라인에 집중 |
| “최근 기록에서 큰 변화가 없습니다” | 건강 상태를 확인한 것처럼 오해 가능 | “기록된 수유·배설은 최근 패턴과 비슷합니다”처럼 관찰 범위를 명시 |
| 무료 AI API 우선 | 민감한 육아·건강 데이터가 제품 개선이나 검토 대상이 될 수 있음 | AI는 후행. 비식별화해도 무료 tier 금지 |
| 완전한 offline-first + Realtime 동시 도입 | 충돌·중복·삭제 복구가 UX보다 먼저 복잡해짐 | 로컬 큐와 멱등 insert 먼저, Realtime은 원격 변경을 로컬 DB에 반영하는 얇은 계층으로 추가 |
| 연속 rolling window 평균 | 서로 심하게 겹치는 창은 독립 표본처럼 보이지만 실제로는 중복 데이터 | 현재 24시간을 제외한 과거의 **겹치지 않는 24시간 창**을 baseline 표본으로 사용 |
| 초기 신생아 개인 baseline 과신 | 생후 수일 동안 패턴 자체가 빠르게 변하고 표본도 적음 | 최소 3개의 비교 사용 가능 과거 창 전에는 “비교 데이터 부족” 표시 |
| 임상 reference를 단순 숫자 규칙으로 모델링 | 적용 연령·수유 방식·조산 여부·출처 충돌을 잃음 | 출처 세트, 버전, 적용 조건, 단위, 근거 수준을 별도 저장 |
| 모든 건강 항목을 처음부터 구조화 | 기록 부담과 스키마 복잡도 증가 | v0.2에는 위험도가 높은 몇 개의 특이사항만 선택형으로 추가 |
| monorepo와 모바일 앱 선행 준비 | 아직 존재하지 않는 mobile 요구가 web 속도를 늦춤 | 한 저장소의 작은 pnpm workspace만 사용; UI 공유는 시도하지 않고 domain/analytics만 분리 |

### 1.3 의료 해석에서 특히 조심할 점

1. 기록되지 않은 이벤트를 실제로 없었던 이벤트로 단정할 수 없다. 화면은 “소변 4회”보다 “기록된 소변 4회”를 기본 표현으로 쓴다.
2. 개인 baseline 변화율은 의학적 위험도나 질병 확률이 아니다.
3. 모유 수유 시간은 섭취량 proxy로 사용하지 않는다.
4. 서로 다른 기관의 reference가 충돌할 때 평균을 내거나 하나의 정상 점수로 합치지 않는다.
5. 건강 특이사항(깨우기 어려움, 청색증, 녹색 구토, 호흡 이상 등)은 일반 trend insight와 다른 안전 경로를 사용한다.
6. “데이터가 부족함”과 “변화 없음”을 구분한다.
7. 임상 rule은 의사 또는 신생아·모유수유 전문 의료인의 검토 없이 자동 경고로 출시하지 않는다.

### 1.4 PWA 현실 제약

- iOS 홈 화면 웹 앱은 설치와 Web Push를 지원하지만, Web Background Sync는 Safari/iOS에서 지원되지 않는다. 따라서 앱이 닫힌 뒤 자동으로 큐가 반드시 전송된다는 가정은 금지한다.
- IndexedDB는 적절한 로컬 원본이지만 절대적인 영구 저장소는 아니다. 저장 공간 압박, 사용자의 사이트 데이터 삭제, 기기 분실에 대비해 서버 동기화 상태를 분명히 보여줘야 한다.
- `navigator.storage.persist()`는 요청할 수 있지만 승인 여부는 브라우저 정책에 달려 있다.
- 수유 타이머는 interval tick 누적이 아니라 `startedAt`, 구간별 side, pause 구간으로 계산해야 한다.
- iOS의 네트워크 복귀 이벤트만 믿지 않고 앱 실행, visibility 복귀, 수동 재시도에서도 큐를 비운다.

---

## 2. MVP 제안: Must / Should / Could / Future

### Must — v0.1 실사용 시작 조건

- 이메일 6자리 OTP 로그인과 지속 session 유지. 최초 설치, 새 기기, 명시적 로그아웃 또는 session 복구 실패 시에만 재인증
- 가족 생성, 두 번째 부모 초대, 여러 아이 추가·관리·전환
- 아기 등록의 유일한 필수 입력은 출생일. 표시 이름은 `아기 1`로 자동 생성해 수정 가능하고, 출생 시각·재태기간·출생체중·키·머리둘레·수유 방식은 선택 또는 `모름`
- 홈: 일령/시간, 최근 기록, rolling 24h 기록 횟수, one-tap 액션
- 모유 수유 타이머: 좌/우 시작, 전환, 일시정지, 종료
- 분유/유축모유: consumed ml 중심의 빠른 입력
- 소변/대변 one-tap 기록과 undo
- 타임라인: 조회, 수정, 삭제
- IndexedDB 선저장, 동기화 큐, 동기화 상태 표시
- 앱 재실행·포커스·온라인 복귀 시 Supabase 동기화
- 24시간 기본 지표와 단위 테스트
- PWA manifest, 홈 화면 설치, 최소 app-shell offline
- 모든 데이터 테이블의 RLS
- versioned JSON 수동 내보내기와 검증 가능한 복원

### Should — v0.2

- 수면 시작·종료·수정과 최근 24시간 수면 요약
- 과거 3~5개 비교 사용 가능 24h 창 기반 개인 baseline
- 절대 변화와 비율을 함께 표시하는 minimal insight
- 체중, 체온, 선택형 건강 특이사항
- 병원 모드: 24h/48h/7일, raw timeline과 객관 수치, 한국어/일본어 선택 표시·출력
- 인쇄 친화 HTML과 PDF 내보내기
- Supabase Realtime로 다른 부모의 변경을 로컬 DB에 반영
- 야간 테마, 큰 글자/VoiceOver/TalkBack 점검
- 데이터 품질 표시: 미동기화, 누락 양, baseline 표본 수

### Could — v0.3~v0.4

- 임상 reference engine과 출처 화면
- 출처와 검수일이 표시되는 월령별 발달·상호작용·놀이 가이드
- 여러 변화 동시 관찰
- ChatGPT 형태의 AI Chat: `일반 정보로 답변`과 `{아이 이름}에게 맞춰 답변`의 저장 기록 조회 범위를 구분하고 읽기 전용 tool calling
- 서버에서 생성한 공유용 PDF
- 알림과 Web Push

### Future

- 예방접종 일정 자동화
- 대변 사진과 분류
- 음성 기록, 위젯, Watch
- Expo/React Native 앱
- 공개 서비스와 다가구 지원
- QR 공유, 의료기관 링크

### MVP에서 명시적으로 제외할 것

- 질병 진단, 정상 점수, 위험 확률
- 사진 업로드
- AI
- 조산아용 임상 판단
- 예방접종 스케줄 계산
- 완전 자동 백그라운드 동기화 보장
- 장기 aggregate table, materialized view, cache, event streaming

---

## 3. 확정된 제품 결정과 추천 결정

| 항목 | 선택 | 대안 | 이유 | 변경 비용 |
|---|---|---|---|---|
| 여러 아이 | DB와 v0.1 UI 모두 여러 아이 지원, active baby 전환 | DB만 대비하고 UI는 1명 | 나중에 UI·cache·query key·동기화 전반을 고치는 비용 방지 | 높음 |
| 수유 세션 | 좌우를 합쳐 1회, 좌우 segment 시간은 별도 보존 | 좌우를 각 1회로 count | 수유 횟수와 interval 의미를 보존 | 높음 |
| 초기 공개 범위 | v0.1은 부모 2명의 가족용 비공개 beta | 처음부터 공개 서비스 | 기록 UX와 동기화를 먼저 검증하고 공개 운영 의무는 공개 전 보완 | 중간 |
| 가족 권한 | v0.1은 `owner`, `parent`만 사용 | `viewer`까지 초기 제공 | 두 부모의 실제 권한을 단순하고 명확하게 유지 | 높음 |
| 부모 초대 | owner가 이메일 지정, 1시간 일회용 code, 로그인 이메일 일치 | 전달 가능한 무기명 link | 초대 탈취와 잘못된 계정 가입 위험 감소 | 중간 |
| 소유권 이전 | owner 1명, parent에게 이전 시 OTP 재확인 | owner 고정 또는 복수 owner | 계정 변경에 대응하면서 고위험 권한을 명확하게 유지 | 높음 |
| 출생 시각 | 출생일 필수, 시각 선택 | 정확한 출생 instant 필수 | 시각을 모르는 경우에도 등록 가능하게 하고 시간 단위 분석만 제한 | 높음 |
| 수면 우선순위 | 스키마는 처음부터 대비, UI는 v0.2 | v0.1 또는 v0.3 | 초기 기록 흐름은 가볍게 두되 최초 제품 목표에서 너무 늦추지 않음 | 낮음 |
| Bottle 양 | `consumed_ml` 주 입력, `offered_ml` 선택 | 둘 다 필수 | 새벽 입력 부담을 줄이고 실제 기록 가치 보존 | 낮음 |
| Feeding quality | MVP 제외 | good/normal/poor | 주관적이며 부모 간 기준이 달라짐 | 낮음 |
| 대변 상세 | 색상 선택, 양/점도/메모는 펼쳐보기 | 전부 기본 노출 | 초기 의미는 보존하되 1-tap 방해 방지 | 낮음 |
| 기저귀 모델 | urine/stool을 한 `DIAPER` 이벤트의 두 flag로 표현 | 별도 urine/stool 이벤트 | 실제 한 기저귀에 둘 다 존재하는 상황과 타임라인을 자연스럽게 표현 | 중간 |
| 기저귀 양 | `urine_amount`, `stool_amount`를 각각 선택 저장 | 공통 `amount` 1개 | 소변·대변 동시 기록에서 의미가 섞이지 않게 함 | 중간 |
| 활성 타이머 | 아기별 1개, 다른 아기에는 별도 timer 가능 | 가족 전체 1개 | 쌍둥이·형제 상황을 막지 않으면서 동일 아기의 중복 기록 방지 | 중간 |
| 타이머 화면 유지 | active timer가 보이는 동안 Screen Wake Lock을 요청하고 pause/end/숨김 시 해제 | 항상 화면 켜짐 또는 미지원 처리 없음 | 한 손 수유 중 화면 잠금을 줄이되 배터리와 플랫폼 거부를 존중 | 낮음 |
| 장시간 타이머 안내 | active 수유 시간이 30분에 도달하면 1회 확인, 자동 종료 없음 | 2시간 또는 자동 종료 | 흔한 종료 누락을 빠르게 알리되 실제 기록을 임의 변경하지 않음 | 낮음 |
| 사진 | Future | MVP | 저장·개인정보·분류 안전성 비용이 큼 | 낮음 |
| 개인 baseline | 과거 최대 5개의 겹치지 않는 24h 창의 median, 최소 3표본 | 5일 평균 | 이상치와 cluster feeding 영향을 덜 받음 | 낮음 |
| insight threshold | metric별 상대·절대 기준을 versioned config로 분리 | 모든 metric에 비율 ≥25%와 절대차 ≥2 일괄 적용 | 횟수·ml·분의 단위와 변동성이 다름. 의료 임계치가 아님 | 낮음 |
| reference persistence | v0.3부터 rule/version snapshot 저장 | MVP부터 | 검토되지 않은 reference의 조기 노출 방지 | 중간 |
| AI provider | v0.4 시점에 OpenAI API를 1차 구현, Gemini Paid를 adapter 후보로 유지 | Gemini Free | API 데이터가 기본 학습에 쓰이지 않고 `store:false` 사용 가능; 무료 Gemini는 민감정보 전송 금지 문구가 있음 | 낮음 |
| AI 대화 저장 | 기본 로컬, 서버 저장 opt-in | 전체 서버 저장 | 부모 질문도 건강정보가 될 수 있음 | 중간 |
| Realtime | v0.2 | v0.1 | 로컬 큐/충돌 규칙이 먼저 안정돼야 함 | 낮음 |
| Soft delete | `deleted_at` tombstone, 30일 복구, 수정자·시각·version 보존 | 즉시 hard delete | 다기기 동기화에서 삭제 전파와 복구 가능 | 낮음 |
| Offline | IndexedDB 선저장 후 Supabase 동기화 | online-only | 네트워크와 무관한 새벽 기록 보장 | 높음 |
| Backup | 초기 Free + versioned JSON export/restore, 실사용 안정화 후 자동 backup 유료 plan 검토 | 복원 없는 export 또는 처음부터 유료 | 실제 복구 가능성을 검증하면서 초기 비용을 낮춤 | 중간 |
| Backup 파일 | 비밀번호 암호화 `.haruwa-backup` 기본, 경고 후 plain JSON 선택 | plain JSON만 제공 | 파일 이동·공유 중 건강정보 노출 감소 | 중간 |
| 로그아웃 | pending sync 확인 후 계정·가족별 로컬 건강 데이터 삭제 | 로그아웃 후 IndexedDB 유지 | 공유 기기와 계정 전환 시 데이터 노출·혼합 방지 | 높음 |
| 오기록 아기 변경 | 같은 가족의 다른 아이로 event 이동 가능, 확인과 수정 이력 보존 | 삭제 후 재입력만 허용 | 여러 아이 환경의 흔한 오기록을 데이터 손실 없이 수정 | 중간 |
| 병원 모드 메모 | 이름·출생일·수치는 기본 표시, 자유 메모는 기본 숨김과 명시적 포함 | 모든 메모 자동 표시 | 의료진에게 필요한 정보와 부모의 사적 메모를 분리 | 낮음 |
| 야간 테마 | system 설정 자동 연동 + `시스템/밝게/어둡게` 수동 override | 시간대 강제 자동 전환 | 실제 방의 밝기와 사용자 선택을 존중 | 낮음 |
| API 방식 | 일반 CRUD는 Supabase client+RLS, privileged use case는 Route Handler | 모든 요청 서버 중계 | 가족용 규모에서 단순하며 보안 경계가 명확 | 중간 |
| 상태 관리 | Dexie reactive query + 작은 React state; Zustand 보류 | Zustand 전역 store | 서버/로컬/전역 상태의 중복을 피함 | 낮음 |
| 차트 | v0.1은 CSS/SVG의 단순 막대·타임라인 | chart library | 번들·접근성·복잡도를 줄임 | 낮음 |
| PDF | 먼저 print CSS, 필요 시 서버 PDF | 처음부터 PDF 엔진 | 모바일 공유/인쇄 가치를 빠르게 검증 | 낮음 |
| 배포 | 개인 사용 중 Vercel Hobby | Cloudflare | Next.js 운영 경로가 단순. 공개/상업화 시 Pro 또는 대안 재검토 | 낮음 |

---

## 4. 최종 기술 스택 제안

### 애플리케이션

- **Node.js**: 프로젝트가 요구하는 최신 Next.js 지원 버전으로 고정
- **Next.js 16.x App Router**: 설치 시점의 최신 patch를 lockfile에 고정
- **React + TypeScript strict mode**
- **Tailwind CSS 4**와 소유 가능한 headless primitive
- **Zod**: API, DB row, 폼 입력, AI tool 결과의 경계 검증
- **React Hook Form**: 상세 입력이 복잡해지는 v0.2부터 선택 도입
- **Dexie**: IndexedDB와 reactive local query
- **Supabase JS / SSR**: Auth, PostgreSQL, Realtime
- **Supabase project region**: `Northeast Asia (Tokyo) / ap-northeast-1`로 고정
- **date-fns** 또는 동등한 작은 날짜 유틸: 계산은 epoch/UTC instant, 표시는 family timezone
- **Vitest**: domain/analytics 단위 테스트
- **Playwright**: 핵심 모바일 플로와 offline E2E

### 사용하지 않을 것

- 별도 Spring API, Redis, Kafka, Kubernetes
- 초기 aggregate table
- ORM을 필수 계층으로 추가하지 않음. SQL migration과 generated DB types로 충분
- AI SDK가 domain/application 인터페이스를 소유하게 하지 않음
- UI 컴포넌트를 무리하게 web/mobile 공용화하지 않음

### 무료 플랜 현실성

가족 2명, 텍스트 이벤트 중심이면 Supabase Free의 500MB DB, 1GB Storage, 2M realtime message, 200 peak connection은 용량상 충분하다. 그러나 Free에는 자동 백업이 없고 1주 비활성 시 pause될 수 있다. 용량이 아니라 **복구 가능성**이 첫 유료 전환 기준이다.

Vercel Hobby는 개인·비상업 용도에 맞는다. 공개 배포나 수익화가 시작되면 Hobby 약관에 기대지 말고 Pro 또는 Cloudflare/OpenNext를 재평가한다.

### Auth email 운영

Supabase 기본 SMTP는 실제 부모 계정용으로 사용하지 않고 Phase 2 실제 device test 전에 custom SMTP를 연결한다. 앱은 Supabase Auth에만 OTP를 요청하고 SMTP provider API를 직접 호출하지 않는다. 따라서 provider 변경은 주로 Supabase의 host/port/credential과 발신 domain DNS를 바꾸는 운영 작업이며 사용자 계정이나 앱 코드를 migration하지 않는다.

유지보수 범위는 다음으로 제한한다.

- 발신 domain의 SPF/DKIM/DMARC 설정과 credential rotation
- bounce·complaint·delivery failure와 provider 상태 모니터링
- Supabase Auth 및 SMTP provider rate limit 조정
- OTP template의 한국어/일본어, 만료·재전송·실패 UX test
- provider 장애 시 credential 전환과 status 안내

가족 beta에서는 발송량이 작으므로 범용 transactional SMTP provider 1개로 충분하다. 공개 확장 시에는 bounce/complaint webhook, 발송 평판, 비용, SLA를 운영 항목으로 승격하되 인증·세션 구조는 유지한다.

### AI 비용 판단

AI는 사용량이 작아 토큰 비용 자체는 매우 낮을 가능성이 높다. 무료 여부보다 데이터 사용 조건을 우선한다. 2026-08 기준 Gemini unpaid service는 입력·출력을 제품 개선에 사용할 수 있고 human reviewer가 볼 수 있으며 민감·개인정보를 제출하지 말라고 명시한다. 이 앱에는 부적합하다. Gemini Paid는 제품 개선에 사용하지 않는다고 명시한다. OpenAI API도 기본적으로 학습에 사용하지 않지만 일반적으로 abuse monitoring log가 최대 30일 보관될 수 있으므로 `store:false`, 최소 context, 공급자 보존 정책 고지가 필요하다.

---

## 5. 전체 시스템 Architecture

```text
┌──────────────────── Mobile PWA ────────────────────┐
│                                                    │
│  UI → Application Use Cases → Domain / Analytics  │
│                    │                 │             │
│                    ↓                 ↓             │
│             Local Repository     Metric Result    │
│                    │                               │
│             IndexedDB (Dexie)                      │
│                    │                               │
│               Sync Queue                           │
└────────────────────┼───────────────────────────────┘
                     │ app open / focus / online
                     ↓
┌──────────────── Supabase ──────────────────────────┐
│ Auth → RLS → PostgreSQL ← Realtime changes         │
│                    │                               │
│       Route Handlers / Server-only services        │
│       ├─ Hospital export                           │
│       ├─ Clinical reference administration         │
│       └─ AI gateway (v0.4)                         │
└────────────────────┼───────────────────────────────┘
                     │ minimal, pseudonymized metrics
                     ↓
              AI Provider Adapter
```

### 데이터 흐름

```text
Tap
 → IndexedDB transaction (성공 시 사용자에게 기록 완료)
 → local event에 pending 표시
 → sync worker가 동일 UUID로 upsert
 → server ACK + version 반영
 → 다른 부모에게 Realtime notification
 → 다른 기기의 IndexedDB에 merge
 → UI/analytics가 로컬 DB에서 재계산
```

### 계층 책임

- **UI**: 입력, 피드백, 접근성, 시각화만 담당
- **Application**: `recordUrination`, `finishBreastfeeding`, `getDashboard` 같은 use case와 권한/transaction orchestration
- **Domain**: entity invariant, enum, 시간·단위 value object
- **Analytics**: 이벤트 배열을 받아 metric/insight 후보를 반환하는 pure function
- **Repository**: 로컬/원격 저장 구현을 숨김
- **Sync**: queue, idempotency, version conflict, tombstone 처리
- **AI gateway**: tool allowlist, 비식별화, 공급자 adapter, 안전 정책

---

## 6. 화면 IA

### 언어 정책

- 전체 앱은 **한국어와 일본어를 모두 지원**하며 설정과 onboarding에서 사용자가 선택한다.
- 언어 선택은 가족 전체가 아니라 부모 계정별 preference로 저장한다. 두 부모가 서로 다른 언어를 선택할 수 있다.
- 첫 사용 추천값은 한국어이며 언제든 설정에서 일본어로 변경할 수 있다.
- 병원 모드에는 부모 UI 언어와 독립적인 `日本語 / 한국어` 전환을 두고, 일본어를 기본값으로 한다.
- 병원용 일본어는 일반 UI의 기계적 번역이 아니라 의료진이 빠르게 읽을 수 있는 짧은 label과 객관 수치 중심의 별도 copy set으로 관리한다.
- event type, metric, observation은 내부의 언어 독립 code를 사용하고, 한국어·일본어 label은 presentation layer에서 매핑한다.
- 부모의 free-text 메모는 자동 번역하지 않는다. 병원 모드에서는 원문으로 표시하고, 추후 명시적 번역 기능을 별도로 검토한다.
- 날짜·시간은 일본 현지 형식과 `Asia/Tokyo` timezone을 사용하되, 모호함을 피하도록 report에 timezone과 생성 시각을 표기한다.

### 기본 내비게이션

```text
하단 5칸
홈 | 타임라인 | 기록 | 분석 | 더보기
```

- **홈**: active baby 선택, 지금 상태, 최근 기록, 24시간 요약, 4개 one-tap 액션
- **타임라인**: 날짜/시간순 기록, 필터, 수정/삭제
- **기록**: 어느 화면에서도 접근하는 quick record sheet. 홈에서는 액션이 이미 노출되어 1 tap
- **분석**: 현재 24시간, 개인 baseline, 이후 일반 reference와 AI 진입점
- **더보기**: 일본어 기본 병원 모드, 아기 프로필, 가족, 내보내기, 동기화 상태, 설정

AI를 하단 독립 탭으로 두는 것은 v0.4 사용 패턴을 확인한 뒤 결정한다. 초기에는 분석 화면의 “기록에 대해 묻기”로 진입시키는 편이 야간 핵심 액션을 방해하지 않는다. 질문을 주제로 분류하지 않고 `일반 정보로 답변 / {아이 이름}에게 맞춰 답변`으로 개인 기록 사용 범위를 선택한다. 사용자별·아이별 대화 문맥과 서버 tool 범위는 [`v0.4-ai-design-ko.md`](v0.4-ai-design-ko.md)를 따른다.

version gating 원칙:

- v0.1 홈은 raw 최근 기록과 `오늘 00:00~현재`를 기본 표시하고 `최근 24시간`으로 전환 가능
- 개인 baseline·변화 문구·수면·체중·체온·병원 모드는 v0.2 전에는 route와 menu를 숨김
- 임상 reference는 v0.3, AI entry는 v0.4 전에는 `준비 중` placeholder도 노출하지 않음

### 화면 트리

```text
Home
├─ Active baby switcher
├─ Current summary
├─ Recent events
├─ Rolling 24h
└─ Quick actions

Timeline
├─ Type/date filters
├─ Event list
└─ Event edit

Record
├─ Breastfeeding timer
├─ Bottle input
├─ Diaper quick detail
└─ Other records (v0.2)

Analysis
├─ Period selector
├─ Recorded metrics
├─ Personal baseline
├─ General references (v0.3)
└─ Ask AI (v0.4)

More
├─ Hospital mode
├─ Baby profile
├─ Family members
├─ Export / backup
├─ Sync status
└─ Settings
```

---

## 7. 모바일 우선 low-fidelity wireframe

### 7.1 Home

```text
┌──────────────────────────┐
│ [하루 ▾]                     동기화 ✓ │
│ 생후 5일 · 112시간                    │
├──────────────────────────┤
│ 최근 기록                             │
│ 최근 수유  01:12 · 1시간 48분 전      │
│ 최근 기저귀 00:43 · 소변              │
├──────────────────────────┤
│ 오늘                    [최근 24시간] │
│ 수유 8회   소변 6회   대변 2회        │
├──────────────────────────┤
│ [ 모유 시작 ] [ 분유 기록 ]           │
│ [ 소변 +1  ] [ 대변 +1  ]             │
│                 [기타 기록]           │
├──────────────────────────┤
│ 홈  타임라인   기록   분석   더보기    │
└──────────────────────────┘
```

### 7.2 Quick Record

```text
┌──────────────────────────┐
│ 빠른 기록                         닫기 │
│                                      │
│ [ 모유 ]        [ 분유/유축모유 ]     │
│ [ 소변 ]        [ 대변 ]              │
│                                      │
│ 최근: 00:43 소변                      │
│ 과거 시각으로 기록                    │
└──────────────────────────┘
```

### 7.3 Breastfeeding Timer

```text
┌──────────────────────────┐
│ 모유 수유                    최소화    │
│                                      │
│              12:48                   │
│          현재 왼쪽  08:21             │
│                                      │
│ [ 왼쪽 ● ]             [ 오른쪽 ]     │
│                                      │
│ [ 일시정지 ]       [ 수유 종료 ]       │
│                                      │
│ ☀ 화면 켜두기 · 시작 01:12             │
│ 화면이 꺼져도 타이머 기록은 계속됨     │
└──────────────────────────┘
```

- 수유 중 반대쪽을 누르면 현재 구간을 닫고 반대쪽 구간을 바로 시작한다.
- 일시정지 중 반대쪽을 누르면 방향 전환과 재시작을 한 번에 처리한다. 이미 선택된 같은 쪽을 누르면 일시정지를 유지한다.
- 같은 수유 기록에 대한 방향 전환·일시정지·계속·종료 명령은 호출 순서대로 직렬 처리한다. 비동기 시각 보정이나 IndexedDB transaction 완료 순서가 바뀌어도 사용자 입력 순서가 뒤집히지 않아야 한다.

### 7.4 Timeline

```text
┌──────────────────────────┐
│ 타임라인                  [오늘 ▾]     │
│ [전체] [수유] [기저귀]                 │
├──────────────────────────┤
│ 01:12  모유  왼 8분 · 오른 6분    ›   │
│ 00:43  기저귀 · 소변               ›   │
│ 어제 22:31 기저귀 · 대변 · 노랑     ›   │
│ 어제 21:08 분유 40 ml              ›   │
├──────────────────────────┤
│ 미동기화 기록 1개          [재시도]    │
└──────────────────────────┘
```

### 7.5 Analysis

```text
┌──────────────────────────┐
│ 분석                                  │
│ [24시간] [3일] [7일]                  │
├──────────────────────────┤
│ 앱에 기록된 최근 24시간 기준           │
│ 수유 8회 · 모유 7회 · 분유 1회         │
│ 분유 섭취량 40ml                       │
├──────────────────────────┤
│ 기록된 소변                            │
│ 소변 4회 · 대변 2회                    │
│ [기간별 기록 보기]                     │
└──────────────────────────┘
```

### 7.6 AI Chat (v0.4)

```text
┌──────────────────────────┐
│ 기록에 대해 묻기                정보 ⓘ │
│                                      │
│ [최근 24시간 요약] [어제와 비교]      │
│                                      │
│ 부모: 오늘 수유 상태 어때?             │
│                                      │
│ AI: 앱에 기록된 최근 24시간 수유는     │
│ 8회입니다. 과거 4개 24시간 창의        │
│ median 9회보다 1회 적습니다.           │
│ 기록만으로 건강 상태를 판단할 수는     │
│ 없습니다.                              │
│ [사용한 데이터] [한계]                 │
├──────────────────────────┤
│ 질문 입력…                       전송  │
└──────────────────────────┘
```

### 7.7 Hospital Mode (v0.2)

```text
┌──────────────────────────┐
│ 医療機関に見せる     [한국어] [印刷/共有]│
│ [24시간] [48시간] [7일]                │
├──────────────────────────┤
│ 基本情報 · 生後5日 · 在胎39週2日       │
│ 出生時3,180g · 最新3,020g (-5.0%)      │
├──────────────────────────┤
│ 授乳9回 · 母乳8 · ミルク1 / 40ml       │
│ 平均間隔2時間31分 · 最長3時間48分       │
│ 排尿6回 · 排便3回                       │
│ 体温36.7–37.2°C                        │
├──────────────────────────┤
│ 特記事項                               │
│ 03:22 起こしにくい                     │
│ 09:14 嘔吐                             │
├──────────────────────────┤
│ 時系列の記録                      [展開] │
└──────────────────────────┘
```

---

## 8. 핵심 UX Flow와 tap 수

### Flow A — 소변 기록

**홈에서 1 tap**

1. `소변 +1` 탭
2. IndexedDB transaction 완료 즉시 haptic 가능한 환경에서는 짧은 피드백
3. 하단 snackbar: `00:51 소변을 기록했어요 · 대변도 함께 · 세부정보 · 실행 취소`
4. 서버 동기화는 별도 진행

`대변도 함께`를 누르면 새 event를 만들지 않고 방금 저장한 diaper event의 `has_stool=true`를 설정한다. 대변 버튼으로 먼저 기록했을 때는 반대로 `소변도 함께`를 제공한다. `세부정보`에서는 `urine_amount`, `stool_amount`, 색상, 점도를 각각 입력한다.

여러 아이가 있을 때 quick action 영역에는 active baby 이름을 항상 표시하고, 완료 snackbar에도 `하루 · 00:51 소변`처럼 대상 아이를 반복한다. 잘못 기록했으면 undo 또는 편집에서 다른 아이로 이동할 수 있다.

실패의 정의는 서버 실패가 아니라 **로컬 저장 실패**다. 서버가 실패하면 기록 완료는 유지하고 “동기화 대기”로 표시한다.

### Flow B — 모유 수유 시작 → 좌/우 변경 → 종료

- 홈 `모유 시작` → `왼쪽 시작/오른쪽 시작`: 2 taps
- `모유 시작`만 눌렀을 때 임의로 왼쪽 타이머를 시작하지 않는다. 하단 선택 화면에서 실제 시작 side를 고른 뒤 타이머를 시작한다.
- 반대쪽 버튼: 1 tap. 이전 side 구간을 timestamp로 닫고 새 구간 시작
- 종료: 1 tap, 즉시 저장. 확인 modal 없음
- 종료 snackbar의 `되돌리기`는 타이머를 이전 상태로 복구
- 타이머를 최소화해도 홈 상단에 persistent mini timer 표시
- 시작 tap의 user activation 안에서 `navigator.wakeLock.request('screen')`을 시도하고 성공 여부를 `화면 켜두기` 상태로 표시
- active segment와 타이머 화면이 visible인 동안만 wake lock 유지. pause·종료·화면 숨김에서 해제하고, 다시 visible이 되면 필요 시 재요청
- 저전력 모드·배터리·브라우저 정책으로 거부 또는 자동 해제될 수 있으므로 실패를 기록 실패로 취급하지 않음
- wake lock이 없어 화면이 꺼져도 timestamp segment로 elapsed를 계산하므로 타이머 데이터는 계속 정확해야 함
- active 수유 시간이 30분에 도달하면 `30분째 수유 중이에요. 계속할까요?`를 session당 1회 표시. 자동 종료하지 않으며 pause 시간은 30분 계산에서 제외
- 종료된 모유 기록은 타임라인의 편집 화면에서 발생 시각과 각 구간의 side·분·초를 직접 수정하고, 구간을 추가하거나 삭제할 수 있음
- 타이머를 늦게 시작한 경우 발생 시각과 구간 시간을 함께 고친다. 기존 pause 간격은 구간 순서에 맞춰 유지하고 좌우·전체 합계는 수정된 segment에서 다시 계산
- 진행 중인 타이머의 구간 시간은 수정하지 못하며, 먼저 종료한 뒤 편집

타이머 상태는 `segments[{side, startedAt, endedAt}]`, `pausedAt`, `status`로 저장한다. 화면 tick은 표시용일 뿐 실제 elapsed 계산의 원본이 아니다.

### Flow C — 분유 기록

- `분유 기록` → 섭취량 preset(40/60/80/100ml) 또는 직접 입력 → 저장: 보통 3 taps
- `분유 기록` 버튼만으로는 event를 만들지 않는다. `consumed_ml` 또는 `양 모름`을 부모가 명시적으로 선택한 뒤에만 저장한다.
- 마지막 섭취량이나 예시값 80ml를 확인 없이 기본값으로 저장하지 않는다.
- milk type은 가장 최근 값을 기본값으로 기억
- `offered_ml`은 “세부정보” 안에 둠
- 실제 섭취량을 모르면 `양 모름`을 허용하고 completeness에 반영
- `0ml`는 준비했지만 실제 섭취하지 않은 known value이며 `양 모름`과 구분
- `consumed_ml > offered_ml`이면 저장 전 확인하되 hard block하지 않음
- 타이머를 놓친 모유 수유는 좌우 시간을 수동 입력하되 내부적으로 segment를 생성
- pause 구간은 모유 수유 시간 합계에서 제외

### Flow D — 과거 기록 수정 / 삭제

- 타임라인 항목 → 편집 → 저장: 3 taps
- quick record는 현재 시각, 편집에서는 과거 발생 시각 입력 가능
- 현재보다 5분 이상 미래인 발생 시각은 저장을 막고 시각 확인
- `occurred_at`과 `created_at`을 분리하고 다른 아이로 event를 옮겨도 `occurred_at`은 유지
- 삭제는 편집 화면 하단 → 삭제 확인: 2 additional taps
- swipe-to-delete는 야간 오조작 위험 때문에 사용하지 않음
- 삭제는 tombstone으로 동기화하고 snackbar에서 일정 시간 복구 가능

### Flow E — 오늘 상태 확인

- 홈 진입만으로 최근 기록, 24시간 값, 개인 baseline 대비를 확인
- insight를 누르면 “현재 값 / 비교 창 / 표본 수 / 계산 방법”을 펼침
- 일반 reference는 별도 블록이며 미구현일 때 개인 baseline을 일반 reference처럼 보이게 하지 않음

### Flow F — AI에게 질문

- 분석 → `기록에 대해 묻기`: 2 taps
- 추천 질문은 1 tap, 자유 질문은 입력 후 전송
- 답변마다 사용 기간, metric, completeness, 한계 표시
- AI가 임의 SQL이나 raw DB에 접근하지 않고 allowlisted application tool만 호출

### Flow G — 병원에서 최근 24시간 보여주기

- 더보기 → 병원에 보여주기 → 기간 확인: 2~3 taps. 일본어가 기본이며 한국어로 전환 가능
- 화면 밝기 확대, 자동 잠금 방지 옵션, 식별정보 표시 여부 선택
- 기본값은 아기 이름·정확한 출생일, raw 수치와 timeline. AI 요약은 넣지 않음
- 부모의 자유 메모는 기본 숨김이며 `메모 포함`을 명시적으로 켠 경우에만 화면·출력에 포함
- 화면을 직접 보여줄 때는 식별정보를 기본 표시하되, PDF/공유를 누르면 식별정보 포함 여부를 한 번 더 확인

---

## 9. Shape 디자인 브리프

### Feature summary

피곤하고 불안할 수 있는 부모가 한 손으로 신생아의 핵심 기록을 남기고, 앱에 기록된 최근 변화와 평소 패턴의 차이를 차분하게 이해하도록 돕는 모바일 우선 개인 도구다.

### Primary user action

가장 자주 발생하는 수유·기저귀 이벤트를 실수 없이 즉시 기록하고 기록 완료 여부를 확신하는 것.

### Design direction

“차분하고 촉각적인 생활 도구”를 지향한다. 병원 EMR처럼 차갑고 조밀하거나 아기 앨범처럼 장식적이지 않아야 한다. 기본은 읽기 쉬운 밝은 테마, 야간에는 순수 검정이 아닌 저휘도 warm-neutral 테마를 제공한다. 상태는 색상만으로 전달하지 않는다.

### Layout strategy

- 엄지 도달 영역에 quick actions
- 첫 화면 상단은 아기 나이와 active timer, 중앙은 최근 상태, 하단은 기록 액션
- 모든 정보를 card로 감싸지 않고 구분선·간격·타이포 위계로 평면화
- 개인 baseline과 일반 reference는 제목·근거·색조를 분리
- desktop에서는 모바일 한 열을 단순 확대하지 않고 timeline과 summary를 2열로 배치

### Key states

- 첫 사용/아기 미등록
- 기록 없음
- baseline 데이터 부족
- 정상 동기화, 동기화 중, offline, 충돌, 로컬 저장 실패
- active/paused timer, 다른 기기의 active timer 발견
- 삭제 후 undo
- 부분 데이터(분유 양 모름, 수유 종료 시각 없음)
- reference 미적용/충돌/만료
- AI unavailable/provider error/safety escalation
- 병원 모드의 데이터 없음

### Interaction model

- tap 즉시 로컬 반영
- secondary details는 snackbar 또는 펼쳐보기
- destructive action만 확인
- hover에 의존하지 않음
- 44×44 CSS px 이상 touch target, 주요 액션은 더 크게
- reduced motion에서 모든 전환 제거 가능

### Content requirements

- `기록됨`, `동기화 대기`, `다른 기기에서 수정됨`, `실행 취소`
- `앱에 기록된 최근 24시간 기준`
- `비교할 과거 기록이 아직 부족합니다`
- `일반적인 참고 정보` / `우리 아기의 최근 기록 패턴`
- `이 정보는 진단이 아니며 기록만으로 상태를 판단할 수 없습니다`
- 오류는 기술 용어 대신 데이터 보존 여부와 다음 행동을 설명

### Recommended implementation references

- interaction design: optimistic action, undo, timer, form
- responsive design: one-hand mobile and hospital desktop/print
- UX writing: uncertainty, missing data, medical boundary
- color/contrast: day/night themes and non-color status
- typography: Korean/Japanese numeral legibility

### Open design questions

- 최종 브랜드 palette와 app icon 선택
- 병원용 일본어 label은 가족 beta에서 일본어 가능한 사용자가 1차 검수하고, 임상 reference/공개 단계에서 일본 의료인 검수를 별도로 확보할 수 있는지

---

## 10. Domain Model

### 10.1 도메인과 persistence를 분리한다

도메인에서 `Urination`, `Stool`, `BreastFeeding`은 각각 중요한 개념이지만 모든 개념을 독립 table로 만들 필요는 없다. 반대로 한 개의 JSON payload가 모든 event를 대신해서도 안 된다.

권장 도메인 관계:

```text
User ─┐
      ├─ FamilyMember ─ Family ─ Baby
User ─┘                         │
                               └─ CareEvent
                                  ├─ FeedingDetail
                                  ├─ DiaperDetail
                                  ├─ SleepDetail
                                  ├─ MeasurementDetail
                                  ├─ HealthObservationDetail
                                  └─ VaccinationDetail

ClinicalReferenceSet ─ ClinicalReferenceRule ─ ClinicalSource

MetricResult ─ PersonalComparison
             └ ReferenceComparison
                         ↓
                  InsightCandidate
```

### 10.2 핵심 invariant

- 모든 event ID는 offline에서 생성 가능한 UUIDv7
- 모든 event는 명시적인 `babyId`를 가지며 query/cache/sync key에도 반드시 `babyId`를 포함
- 기기마다 active baby를 기억하되 quick action 영역에서 항상 현재 아이를 표시
- 모든 실제 시각은 UTC instant로 저장하고 family timezone으로 표시
- 아기 출생일은 필수이고 출생 시각은 선택이다. 시각이 없으면 `birthInstant`와 `ageHours`는 만들지 않는다
- `endedAt >= occurredAt`
- 모유 수유 세션은 좌/우 합쳐 1 feeding event
- bottle consumed/offered 값은 음수가 아니며 합리적 상한을 validation하되 상한 초과를 DB에서 조용히 버리지 않음
- diaper는 `hasUrine || hasStool`
- 수정은 `version`을 증가시키고 삭제는 `deletedAt` 설정
- analytics는 기본적으로 deleted event를 제외
- 동일 ID upsert는 중복 event를 만들지 않음
- 한 아기의 event에 접근하려면 사용자가 그 아기의 family member여야 함
- 활성 모유 타이머는 아기별 최대 1개가 원칙이며, 서로 다른 아이의 timer는 동시에 존재 가능

### 10.3 주요 value object

- `Instant`: epoch milliseconds 또는 ISO UTC
- `FamilyTimeZone`: IANA timezone, 기본 `Asia/Tokyo`
- `Age`: 항상 존재하는 `ageDaysByDate`와, 출생 시각이 있을 때만 존재하는 `ageHours`, `ageDaysCompleted`
- `DurationSeconds`
- `Milliliters`
- `Grams`, `Centimeters`, `Celsius`
- `MetricWindow`: 반열린 구간 `[from, to)`
- `DataCompleteness`: `USABLE`, `DEGRADED`, `UNKNOWN` 상태와 known/unknown field, sync/conflict/명시적 누락 정보
- `ReferenceProvenance`: set ID, version, rule ID, source IDs

### 10.4 Metric과 Insight는 처음에는 table이 아니다

v0.1~v0.2에서 `MetricResult`, `PersonalComparison`, `InsightCandidate`는 raw event로부터 요청 시 계산되는 TypeScript 객체다. 수십만 이벤트가 쌓이는 서비스가 아니므로 저장·캐시보다 정의와 테스트가 중요하다.

reference를 사용하는 insight나 병원 report를 재현해야 하는 v0.3부터 다음 snapshot만 저장한다.

- report 생성 시각과 기간
- 계산 engine version
- 사용한 reference set/version/rule IDs
- 표시된 metric 값
- 생성 당시의 설명 텍스트

---

## 11. PostgreSQL Schema 초안

### 11.1 공통 규칙

- PK: `uuid`
- 시각: `timestamptz`
- 계측값은 문자열이 아닌 `numeric` 또는 integer base unit
- enum은 자주 바뀌지 않는 핵심 상태만 PostgreSQL enum 또는 check constraint로 사용
- 모든 public table에 RLS
- 생성/수정 시각은 DB trigger로 일관되게 관리
- `note`는 제한 길이(예: 2,000자)와 plain text
- local-only sync metadata(`pending`, retry count)는 서버 table에 저장하지 않음

### 11.2 인증·가족·아기

#### `profiles`

| column | type | note |
|---|---|---|
| `id` | uuid PK/FK → `auth.users.id` | 사용자 ID |
| `display_name` | text nullable | 가족 내 표시명 |
| `preferred_locale` | text | `ko-KR` 또는 `ja-JP` |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

#### `families`

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `name` | text nullable | 예: 우리 가족 |
| `timezone` | text not null | IANA timezone |
| `created_by` | uuid FK → profiles | |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

#### `family_members`

| column | type | note |
|---|---|---|
| `family_id` | uuid FK | composite PK |
| `user_id` | uuid FK | composite PK |
| `role` | text | v0.1은 `owner`, `parent`만 사용 |
| `joined_at` | timestamptz | |

v0.1 권한은 다음과 같이 고정한다.

- `owner`, `parent`: 기록 생성·조회·수정·복구, 병원 모드와 병원용 출력 사용
- `owner`: 가족 초대·구성원 제거, 아기 archive, 전체 가족 backup export/restore와 가족 삭제
- 아기 삭제 UI는 실제 hard delete 대신 archive로 처리하고 연결된 기록을 보존한다. 마지막 active 아기와 진행 중 수유 timer가 있는 아기는 archive하지 않는다.
- family마다 active owner는 정확히 1명이며 partial unique constraint와 transaction으로 보장
- owner가 parent에게 소유권을 이전할 때 이메일 OTP를 다시 확인하고 한 transaction에서 두 role을 교환
- `viewer`는 조부모·의료진 공유 요구를 별도로 검증하기 전에는 만들지 않는다.
- 구성원 제거는 다음 온라인 권한 확인 때 해당 기기의 가족 로컬 데이터를 삭제하지만, 이미 내려받은 offline 데이터의 원격 삭제를 보장할 수 없음을 공개 단계의 정책에 명시한다.

owner가 이메일 계정 자체를 잃은 경우 가족 beta에서는 parent의 기록·조회는 계속 허용하되 owner 전용 관리 기능은 잠긴다. 운영자가 Supabase admin에서 수동 확인·복구하며, 공개 전에는 지원 절차와 본인 확인을 갖춘 owner recovery를 별도 설계한다. 이메일에 접근 가능한 정상 상황에서는 기존 owner가 OTP 재확인 후 소유권을 이전한다.

#### `family_invites`

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `family_id` | uuid FK | |
| `code_hash` | text | 1시간 일회용 code의 원문 저장 금지 |
| `invited_email_hmac` | text | server-side key로 정규화 이메일을 HMAC; client 임의 생성 금지 |
| `expires_at` | timestamptz | |
| `accepted_at` | timestamptz nullable | 1회 사용 |
| `accepted_by` | uuid FK nullable | 수락한 parent |
| `revoked_at` | timestamptz nullable | 새 code 발급 시 이전 code 폐기 |
| `created_by` | uuid FK | |

초대 생성·수락은 privileged Route Handler 또는 DB function을 통한다. code를 입력한 로그인 계정의 정규화 이메일 HMAC이 `invited_email_hmac`과 일치해야 하며, 만료·1회 사용·rate limit을 검사한 뒤 parent membership을 만든다.

#### `babies`

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `family_id` | uuid FK | |
| `display_name` | text | AI context에서 제외 |
| `birth_date` | date | 필수, 사용자가 입력한 현지 출생일 |
| `birth_time` | time nullable | 선택, 모르면 null |
| `birth_timezone` | text | IANA timezone, 기본 `Asia/Tokyo` |
| `gestational_age_days` | smallint nullable | `39주 2일`은 275일 |
| `birth_weight_g` | numeric(6,1) nullable | |
| `birth_height_cm` | numeric(4,1) nullable | |
| `birth_head_circumference_cm` | numeric(4,1) nullable | |
| `feeding_method` | text | breast, formula, mixed, unknown |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |
| `archived_at` | timestamptz nullable | 삭제 대신 archive |

### 11.3 Care event

#### `care_events`

| column | type | note |
|---|---|---|
| `id` | uuid PK | client UUIDv7 |
| `baby_id` | uuid FK → babies | |
| `event_type` | text | FEEDING, DIAPER, SLEEP, MEASUREMENT, HEALTH, VACCINATION |
| `occurred_at` | timestamptz | start 또는 occurrence |
| `ended_at` | timestamptz nullable | feeding/sleep |
| `note` | text nullable | |
| `created_by` | uuid FK → profiles | |
| `updated_by` | uuid FK → profiles | 마지막 수정자 |
| `source_device_id` | uuid | support용 opaque ID |
| `version` | integer default 1 | optimistic concurrency |
| `created_at` | timestamptz | 서버 시각 |
| `updated_at` | timestamptz | 서버 시각 |
| `deleted_at` | timestamptz nullable | tombstone |

DB check: `ended_at is null or ended_at >= occurred_at`.

#### `feeding_details`

| column | type | note |
|---|---|---|
| `event_id` | uuid PK/FK → care_events | |
| `method` | text | BREAST, BOTTLE |
| `milk_type` | text nullable | FORMULA, EXPRESSED_BREAST_MILK |
| `offered_ml` | numeric(5,1) nullable | optional |
| `consumed_ml` | numeric(5,1) nullable | primary bottle value |

method별 허용 column 조합은 check constraint와 application validation을 함께 사용한다.

#### `feeding_segments`

정확한 timer 복구와 side 전환 이력이 필요하므로 합계만 저장하지 않고 segment를 보존한다.

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `event_id` | uuid FK → care_events | |
| `side` | text | LEFT, RIGHT |
| `started_at` | timestamptz | |
| `ended_at` | timestamptz nullable | active segment 가능 |
| `sequence` | smallint | unique(event_id, sequence) |

예를 들어 `왼쪽 5분 → 일시정지 → 오른쪽 7분`은 segment 2개가 원본이다. 화면의 `왼쪽 5분 / 오른쪽 7분 / 총 12분`은 이 원본에서 계산한다. 같은 합계를 `feeding_details`에도 중복 저장하면 segment만 수정했을 때 서로 다른 값이 될 수 있으므로 v0.1에서는 합계 column을 두지 않는다. 성능 필요가 실제로 확인될 때만 재계산 가능한 cache를 추가한다.

#### `diaper_details`

| column | type | note |
|---|---|---|
| `event_id` | uuid PK/FK | |
| `has_urine` | boolean | |
| `has_stool` | boolean | 적어도 하나 true |
| `urine_amount` | text nullable | SMALL, MEDIUM, LARGE; `has_urine=true`일 때만 |
| `stool_amount` | text nullable | SMALL, MEDIUM, LARGE; `has_stool=true`일 때만 |
| `stool_color` | text nullable | MECONIUM_BLACK, DARK_GREEN, GREEN, YELLOW, BROWN, RED, PALE_WHITE, OTHER, UNKNOWN |
| `stool_consistency` | text nullable | controlled vocabulary |

v0.1에서 stool color는 부모가 관찰한 원자료로만 저장하고 건강 판정·경고에 직접 사용하지 않는다. 한국어·일본어 label과 실제 swatch는 별도 copy/token mapping으로 관리한다. 소변 색상은 v0.1 schema에 넣지 않고 필요성을 확인한 뒤 migration으로 추가한다.

#### `sleep_details` (v0.2)

현재는 `care_events.occurred_at/ended_at`만으로 충분하므로 빈 detail table은 만들지 않는다. 나중에 수면 위치/품질 같은 실제 필드가 생길 때 추가한다.

#### `measurement_details` (v0.2)

| column | type | note |
|---|---|---|
| `event_id` | uuid PK/FK | |
| `kind` | text | WEIGHT, HEIGHT, HEAD_CIRCUMFERENCE, TEMPERATURE |
| `value` | numeric(7,2) | base unit |
| `unit` | text | G, CM, CELSIUS; kind과 check |
| `measured_at_facility` | boolean nullable | |

#### `health_observation_items` (v0.2)

건강 특이사항은 sparse하고 확장 가능하므로 고정 nullable column 수십 개 대신 item row를 사용한다.

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `event_id` | uuid FK | |
| `code` | text | ALERTNESS, FEEDING_BEHAVIOR, VOMITING, SKIN, BREATHING, RASH |
| `value` | text | controlled vocabulary |

정상 상태를 매번 저장하지 않고 특이사항만 저장한다. 임상적으로 중요한 code/value 목록은 application 배포와 함께 versioning한다.

#### `vaccination_details` (Future)

| column | type | note |
|---|---|---|
| `event_id` | uuid PK/FK | |
| `vaccine_code` | text | 표준화 가능한 내부 code |
| `display_name` | text | 당시 표시명 snapshot |
| `dose_number` | smallint nullable | |
| `provider_name` | text nullable | AI에는 제외 |
| `lot_number` | text nullable | 민감 운영정보 |
| `adverse_reaction` | text nullable | |

### 11.4 Reference tables (v0.3)

#### `clinical_reference_sets`

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | 예: JP newborn reference 2026 |
| `version` | text | immutable version |
| `locale` | text | ja-JP, global 등 |
| `status` | text | DRAFT, REVIEWED, ACTIVE, RETIRED |
| `reviewed_by` | text nullable | 임상 reviewer 식별 |
| `reviewed_at` | timestamptz nullable | |
| `effective_from` | date nullable | |
| `effective_to` | date nullable | |

#### `clinical_sources`

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `organization` | text | |
| `title` | text | |
| `url` | text | direct source |
| `published_at` | date nullable | |
| `retrieved_at` | timestamptz | |
| `document_version` | text nullable | |
| `locator` | text nullable | page/section |
| `notes` | text nullable | |

#### `clinical_reference_rules`

| column | type | note |
|---|---|---|
| `id` | uuid PK | |
| `reference_set_id` | uuid FK | |
| `source_id` | uuid FK | 한 source의 규칙; 충돌 source는 별도 rule |
| `metric_key` | text | 예: recordedUrinationCount24h |
| `age_from_hours` | integer nullable | inclusive |
| `age_to_hours` | integer nullable | exclusive |
| `feeding_method` | text nullable | |
| `gestational_context` | text nullable | TERM 등 |
| `operator` | text | RANGE, MIN, MAX, TEXT_ONLY |
| `lower_bound` | numeric nullable | |
| `upper_bound` | numeric nullable | |
| `unit` | text nullable | |
| `message_key` | text | 진단이 아닌 reference copy |
| `evidence_grade` | text nullable | source가 제공할 때만 |
| `editorial_notes` | text nullable | 적용 제한 |

### 11.5 Report snapshot (v0.3)

`generated_reports(id, baby_id, from_at, to_at, analytics_version, reference_set_id, reference_version, payload_jsonb, created_by, created_at)`.

여기서 JSONB는 **원본 event store**가 아니라 이미 생성된 immutable report snapshot에 적절하다.

### 11.6 Index

필수:

```text
care_events (baby_id, occurred_at desc) where deleted_at is null
care_events (baby_id, updated_at)            -- incremental sync
care_events (baby_id, event_type, occurred_at desc) where deleted_at is null
care_events (source_device_id, updated_at)
feeding_segments (event_id, sequence)
babies (family_id)
family_members (user_id, family_id)
clinical_reference_rules (reference_set_id, metric_key, age_from_hours, age_to_hours)
```

`occurred_at`은 사용자 수정 시각이 아니라 실제 사건 시각이다. sync cursor는 `updated_at + id`를 사용해야 한다.

### 11.7 RLS

DB function `is_family_member(target_family_id)`를 `security definer`로 만들 경우 search path를 고정하고 실행 권한을 최소화한다.

- profile: 본인 select/update
- family/family_members: 해당 family member만 select
- family 변경: owner만
- baby/care_event/detail: baby가 속한 family의 member만 select/insert/update
- delete 권한: hard delete revoke, `deleted_at` update만 허용
- clinical active set: authenticated read-only
- clinical draft/admin write: client에 노출하지 않고 server role만
- 모든 operation에 select/insert/update를 분리해 정책 테스트 작성

`service_role` key는 브라우저 bundle, 로그, error message 어디에도 포함하지 않는다.

### 11.8 충돌 규칙

- **새 event**: client UUID로 idempotent upsert
- **서로 다른 event**: 모두 보존
- **같은 event 동시 수정**: `version` compare-and-swap. server version 불일치 시 자동 덮어쓰지 않고 두 버전을 로컬 conflict record로 보존
- **삭제 vs 수정**: tombstone이 우선하지 않는다. 사용자에게 “다른 기기에서 삭제/수정됨”을 보여주고 선택
- **오기록 아기 변경**: 같은 family 안에서 `baby_id`를 변경할 수 있다. 대상 아기 이름을 확인하고 `updated_by`, `updated_at`, `version`에 이력을 남긴다
- **active timer**: 한 baby에 여러 active timer를 DB hard constraint로 막기보다 감지한다. 두 기기가 offline에서 만든 session은 자동 병합하지 않고 모두 보존한 뒤, 사용자가 하나를 유지·수정·삭제하도록 한다

삭제 lifecycle은 데이터 내용과 삭제 표식을 분리한다.

1. 삭제 즉시 server에 tombstone을 만들고 모든 기기에서 일반 조회·분석에서 제외한다.
2. 30일 동안 event 내용과 detail을 보존하여 사용자가 복구할 수 있게 한다.
3. 30일 후에는 note, 수유량, 색상 같은 건강 payload를 제거한다.
4. v0.1 가족 beta에서는 `event_id`, `family_id`, `deleted_at` 같은 최소 삭제 표식을 계속 유지한다. 오래 offline이던 기기가 같은 UUID를 다시 올리면 server는 이 표식으로 재삽입을 거절한다.
5. 공개 단계에서는 device last-seen/삭제 수신 확인, 장기 미접속 기기의 강제 full resync, 법적 보존 기간을 함께 설계한 뒤 최소 표식의 최종 purge 기간을 정한다.

따라서 사용자에게 보이는 복구 기간은 30일이지만, 삭제된 건강정보 전체를 계속 보존하는 것은 아니다. `created_by`, `updated_by`, `updated_at`, `version`은 병원 화면 자체보다 편집 이력 확인 화면에서 사용한다.

부모 2명의 작은 규모에서는 CRDT보다 이 규칙이 설명 가능하고 테스트하기 쉽다.

---

## 12. API / Application Layer

### 12.1 command use cases

```text
createFamily()
inviteFamilyMember()
createBaby()

recordDiaper({ hasUrine, hasStool, occurredAt, details? })
startBreastFeeding({ side, startedAt })
switchBreastSide({ eventId, side, at })
pauseBreastFeeding({ eventId, at })
resumeBreastFeeding({ eventId, side, at })
finishBreastFeeding({ eventId, endedAt })
recordBottleFeeding({ milkType, consumedMl?, offeredMl?, occurredAt })

updateCareEvent({ id, expectedVersion, patch })
deleteCareEvent({ id, expectedVersion })
restoreCareEvent({ id, expectedVersion })
```

### 12.2 query use cases

```text
getHomeDashboard({ babyId, now })
getTimeline({ babyId, from, to, types, cursor })
getMetrics({ babyId, metrics, window })
compareWithPersonalBaseline({ babyId, metric, currentWindow, options })
getInsightCandidates({ babyId, window })
getHospitalReport({ babyId, from, to })
getSyncStatus({ babyId })
```

### 12.3 server-only use cases

```text
acceptFamilyInvite()
activateClinicalReferenceSet()
generateHospitalPdf()
askAI()
```

### 12.4 Repository contract

UI는 Supabase table을 직접 import하지 않는다. `CareEventRepository`는 local-first application service 뒤에 둔다.

```text
saveLocal(event)
getLocalByWindow(query)
enqueueMutation(mutation)
applyRemoteChanges(changes)
markSynced(id, serverVersion)
markConflict(conflict)
```

DB row ↔ domain mapping은 `packages/data-access` 한 곳에만 둔다. 이렇게 해야 스키마 변경이 모든 component로 번지지 않는다.

---

## 13. Analytics Model과 metric 정의

### 13.1 공통 semantics

- 분석 기본 구간은 `[now - 24h, now)`인 반열린 rolling window. 홈 기본 요약은 사용자 현지 시각의 `[오늘 00:00, now)`이며 `최근 24시간`으로 전환 가능
- event 포함 기준은 원칙적으로 `occurred_at`
- 사용자 timezone은 표시와 calendar grouping에만 사용. rolling duration은 실제 elapsed 24시간
- 모든 count 명칭과 UI copy는 `recorded` 의미를 가진다
- 삭제 event 제외, 같은 ID의 수정은 실제 수정 시각 우선 canonical version만 포함
- 계산 결과는 value 외에 `window`, `sampleSize`, `completeness`, `analyticsVersion`을 포함

### 13.2 핵심 metric 사전

| metric key | 정확한 정의 | 주의 |
|---|---|---|
| `recordedFeedingCount` | 시작 시각이 window에 있는 완료 또는 진행 중 feeding session 수. 좌/우는 합쳐 1회, breast+bottle 합산 | 중단된 오기록 제외 규칙 필요 |
| `recordedBreastfeedingCount` | method=BREAST인 feeding 수 | duration은 섭취량 아님 |
| `recordedBottleFeedingCount` | method=BOTTLE인 feeding 수 | |
| `bottleConsumedMlTotal` | window의 known `consumed_ml` 합 | unknown 건수 함께 표시 |
| `breastfeedingDurationTotal` | breast segment의 실제 겹치는 duration 합 | 열린 segment는 `now`까지, 섭취량 해석 금지 |
| `leftBreastDuration` | LEFT segment와 window의 교집합 seconds 합 | session 시작이 window 밖이어도 겹친 duration 포함 |
| `rightBreastDuration` | RIGHT segment와 window의 교집합 seconds 합 | 동일 |
| `feedingIntervalAverage` | 각 feeding 시작과 직전 feeding 시작의 차이 중 “후행 시작”이 window 안인 gap의 평균 | window 직전 predecessor 1건 조회 |
| `feedingIntervalMedian` | 같은 gap 집합의 median | 개인 변화 후보에는 average보다 이 값을 우선, gap 3개 미만이면 없음 |
| `feedingIntervalLongest` | 같은 gap 집합의 최댓값 | 데이터 2건 미만이면 없음 |
| `recordedUrinationCount` | occurred_at이 window 안이고 `has_urine=true`인 diaper 수 | “기록된” 횟수 |
| `urinationIntervalAverage` | 후행 소변 event가 window 안인 연속 gap 평균 | 직전 event 1건 포함 |
| `recordedStoolCount` | occurred_at이 window 안이고 `has_stool=true`인 diaper 수 | 같은 diaper가 urine와 stool 각각 1 count 가능 |
| `recordedSleepDuration` | sleep interval과 window 교집합 합 | v0.2 |
| `latestWeightG` | `to` 이전 가장 최근 weight 측정 | 측정 시각 표시 |
| `weightChangeFromBirthPct` | `(latest - birth) / birth × 100` | 측정 기기·시각 차이 표시 |
| `temperatureMinMax` | window 내 known temperature 최솟값/최댓값 | 측정 방식이 다르면 분리 고려 |
| `ageHours` | 출생 시각이 있을 때만 `floor((at - birthInstant)/1h)` | 시각이 없으면 값 없음, 추정 시각 생성 금지 |
| `ageDaysCompleted` | 출생 시각이 있을 때만 `floor((at - birthInstant)/24h)` | calendar date 차이가 아님 |
| `ageDaysByDate` | 현재 현지 날짜와 `birth_date`의 calendar date 차이 | 출생 시각이 없을 때 사용하는 날짜 기준 표기임을 UI에 명시 |

### 13.3 Personal baseline

현재 window가 `[T-24h, T)`라면 표본은 다음처럼 겹치지 않는다.

```text
W1 [T-48h,  T-24h)
W2 [T-72h,  T-48h)
W3 [T-96h,  T-72h)
W4 [T-120h, T-96h)
W5 [T-144h, T-120h)
```

- 최대 5개, 최소 3개의 **비교 사용 가능(USABLE)** window
- 아기 출생 전과 겹치는 window는 제외
- 대표값은 median
- baseline이 0이면 비율을 계산하지 않고 절대차만 표시
- 현재 값과 baseline 모두 raw로 표시
- `changePct = (current - baseline) / baseline × 100`
- 비교가 가능할 때만 “24시간 구간 3개”처럼 부모가 이해할 수 있는 단위로 표본 범위를 표시한다. 준비 중에는 `n=0` 같은 내부 통계 표기를 노출하지 않는다.

초기 생후 수일은 baseline이 없는 것이 올바른 결과다. 일반 reference로 빈자리를 몰래 채우지 않는다. 앱은 부모가 모든 실제 사건을 빠짐없이 기록했는지 객관적으로 알 수 없으므로 `COMPLETE`라고 단정하지 않는다.

비교 window의 데이터 품질 상태:

- `USABLE`: window 전체가 앱 사용 시작 이후이고, 해결되지 않은 conflict가 없으며, 장시간 미동기화나 사용자의 `기록 누락 있음` 표시가 없음
- `DEGRADED`: 미동기화·conflict·명시적 기록 누락 중 하나 이상이 있음. raw 값은 표시하되 baseline 표본에서는 제외
- `UNKNOWN`: 앱 사용 시작 전후가 섞였거나 품질을 판단할 정보가 부족함. baseline 표본에서는 제외

event 수가 많다는 이유만으로 `USABLE`이라고 판단하지 않는다. v0.2에는 사용자가 특정 기간에 `기록을 충분히 못 했어요`를 표시하고 취소할 수 있는 가벼운 기능을 추가한다.

### 13.4 Minimal insight

v0.2의 insight는 진단이 아닌 UX 요약이다.

```text
if baselineSamples >= 3
and abs(current - baselineMedian) >= metric.absoluteThreshold
and abs(changePct) >= metric.relativeThreshold
then notable personal change candidate
```

초기 product threshold 제안:

| metric | 상대차 | 절대차 | 추가 조건 | v0.2 처리 |
|---|---:|---:|---|---|
| `recordedFeedingCount` | 25% | 2회 | baseline 3개 이상 | 기록상 변화 후보 |
| `recordedUrinationCount` | 25% | 2회 | baseline 3개 이상 | 기록상 변화 후보 |
| `recordedStoolCount` | — | — | 생후 일수·수유 방식에 따라 변동이 커 일괄 기준 부적합 | raw 비교만, 자동 insight 없음 |
| `bottleConsumedMlTotal` | 25% | 30ml | unknown 섭취량이 있으면 제외 | 기록상 변화 후보 |
| `breastfeedingDurationTotal` | 25% | 20분 | duration은 섭취량이 아님을 함께 표시 | `수유 시간 기록` 변화만 표현 |
| `feedingIntervalMedian` | 25% | 30분 | 현재와 각 baseline window에 gap 3개 이상 | 기록상 변화 후보 |
| `recordedSleepDuration` | 25% | 60분 | v0.2 도입, 수면 누락 표시가 없을 때 | 초기에는 raw 비교 중심 |
| 체중·체온·건강 특이사항 | — | — | 개인 변화용 일반 threshold 적용 금지 | raw 값과 측정 시각만 표시 |

위 숫자는 의료 기준이 아니라 작은 변동을 매번 알림처럼 보여주지 않기 위한 **초기 제품 노이즈 필터**다. `metric_threshold_config`에 version을 붙이고 가족 dogfood 결과로 조정한다. 후생노동성 자료도 수유 횟수·양, 배설, 활기 등을 출생체중·재태기간·영양 방법과 함께 개별적으로 보도록 안내하므로, 이 표를 정상/비정상 판정에 사용하지 않는다.

문구 예:

> 앱에 기록된 소변은 최근 24시간 4회입니다. 과거 4개 24시간 구간의 median 7회보다 3회 적습니다(-43%). 기록 누락 여부와 다른 변화를 함께 확인해 주세요.

### 13.5 Multi-signal observation

v0.3 이전에는 scalar score나 `낮음/중간/높음` severity를 만들지 않는다. 도입 시에도 다음 조건을 사용한다.

- 서로 다른 영역 2개 이상(예: feeding + urine)
- 각 signal이 독립적인 metric threshold와 최소 표본을 통과
- 동일 원천을 중복 count하지 않음(수유 횟수 감소와 수유 간격 증가처럼 강하게 종속된 metric)
- structured health red flag는 trend 점수에 섞지 않고 별도 safety path

표현:

> 최근 기록에서 수유와 소변이 각각 우리 아기의 최근 기록 패턴보다 적게 기록되었습니다.

금지 표현:

- 탈수 가능성 70%
- 위험 점수 82
- 비정상입니다
- 안심해도 됩니다

### 13.6 데이터 품질

각 metric 결과는 다음을 가진다.

```text
value
window
eventCount
unknownFieldCount
pendingSyncCount
conflictCount
baselineSampleCount
calculationVersion
```

이 값이 있어야 AI와 병원 모드도 수치의 한계를 설명할 수 있다.

### 13.7 테스트 케이스

- 정확히 24시간 경계에 있는 event
- timezone offset과 DST가 있는 timezone
- Japan timezone 고정 사용
- 출생 전 window
- 진행 중 수유와 pause
- 좌우 전환 반복
- window 밖에서 시작해 안에서 끝난 duration
- bottle ml unknown
- baseline 0, 표본 2개, 표본 3개
- 삭제, 복원, 중복 UUID, conflict
- 기저귀 하나에 소변+대변 동시
- 미래 시각 오입력
- 기기 시계가 server보다 크게 어긋난 경우

---

## 14. Clinical Reference Engine

### 14.1 원칙

1. reference는 코드 상수가 아니라 검토·버전 관리되는 콘텐츠다.
2. 한 source의 문장을 곧바로 alert threshold로 바꾸지 않는다.
3. source의 대상, 연령, 수유 방법, 조산 여부, 측정 정의가 metric semantics와 일치해야 한다.
4. 여러 source가 충돌하면 합치거나 평균내지 않고 각각 보존한다.
5. 사용자가 적용 근거와 출처를 열어볼 수 있어야 한다.
6. rule이 맞지 않거나 애매하면 비교 결과를 내지 않는다.

### 14.2 pipeline

```text
Official source discovery
 → source metadata capture
 → rule extraction draft
 → metric semantic mapping
 → clinical review
 → immutable reference set version
 → activation
 → deterministic matching
 → ReferenceComparison + provenance
 → UI explanation
```

### 14.3 rule matching

입력:

```text
metricKey
metricValue + unit
ageHours
feedingMethod
gestationalAge/context
locale
at
```

선택 순서:

1. ACTIVE이며 효력 기간 안인 set
2. metric key와 단위 일치
3. `age_from_hours <= ageHours < age_to_hours`
4. feeding/gestational condition이 일치하거나 명시적으로 any
5. 하나의 source rule을 개별 comparison으로 평가

결과:

```text
status: BELOW_REFERENCE | WITHIN_REFERENCE | ABOVE_REFERENCE | TEXT_ONLY | NOT_APPLICABLE
messageKey
source
referenceSetVersion
ruleId
limitations
```

### 14.4 충돌 처리

동일 metric에 여러 공신력 있는 source가 다른 범위를 제시하면:

- “기관별 참고 정보가 다릅니다” 표시
- 각 source와 적용 조건을 나란히 제공
- 앱이 임의 우선순위로 하나를 정상 기준처럼 표시하지 않음
- 일본 현지 source를 기본 노출할 수는 있지만 다른 source를 삭제하지 않음

### 14.5 source 우선순위

1. 일본 정부·공공기관과 전문학회가 공개한 최신 지침
2. WHO/UNICEF 등 국제기구
3. CDC/NHS 등 국가 공공기관
4. 공인 대학병원/의료기관 자료
5. 그 외 자료는 참고 탐색용이며 rule activation 금지

초기 후보로 WHO newborn care, WHO infant feeding, CDC breastfeeding frequency, NHS breastfeeding/diaper guidance를 검토할 수 있다. 단, 국가와 대상 집단이 다르므로 일본 앱의 단일 threshold로 그대로 전환하지 않는다.

### 14.6 editorial governance

- source URL, 발행일, 검색일, 문서 version, section/page 보존
- 원문 전체 복제 대신 rule의 근거 위치와 짧은 요약 보존
- rule draft와 active 권한 분리
- clinical reviewer와 review date 저장
- source URL을 주기적으로 확인하고 만료/404 시 `needs_review`
- 기존 active version은 수정하지 않고 새 version 생성
- UI에는 “참고 정보 갱신일” 표시

### 14.7 reference와 safety advice 분리

reference range 비교와 위험 징후 안내는 같은 engine이 아니다. 깨우기 어려움, 청색증, 호흡 이상 같은 structured observation은 clinician-reviewed fixed safety content를 표시한다. 이 경로는 개인 baseline이 충분한지와 관계없이 작동하며 AI 문장 생성에 의존하지 않는다.

### 14.8 월령별 발달·놀이 가이드 (v0.3)

수유·배설 수치의 reference와, 부모가 시도해볼 수 있는 발달·상호작용 활동은 서로 다른 콘텐츠다. 후자는 진단이나 발달 평가가 아니라 **“이 시기에 이런 상호작용을 해볼 수 있어요”**라는 선택형 가이드로 제공한다.

예시 주제:

- 얼굴 보기, 말 걸기, 노래와 책 읽기
- 선명한 명암 대비 무늬나 그림 함께 보기
- 깨어 있고 보호자가 지켜보는 상태에서 하는 tummy time
- 손 뻗기, 물건 따라보기, 소리와 표정 주고받기

콘텐츠 row는 다음을 가진다.

```text
development_guide_id
locale
age_from_days / age_to_days
adjusted_age_policy
category
title / summary / steps
safety_notes / not_applicable_notes
source_ids
content_version
reviewer / reviewed_at / next_review_at
status: DRAFT | REVIEWED | ACTIVE | RETIRED
```

표시 원칙:

- `해야 한다`, `정상이다`보다 `시도해볼 수 있다`라는 표현을 기본으로 함
- 정확한 시작 주수·분량을 임의로 고정하지 않고 source의 대상과 조건을 함께 저장
- 조산아는 교정 연령 적용 여부를 콘텐츠별로 명시
- tummy time은 수면 자세와 혼동되지 않도록 **깨어 있을 때, 보호자가 지켜볼 때**라는 안전 문구를 항상 함께 표시
- 아이가 싫어하거나 건강상 특이사항이 있으면 중단하고 담당 의료진과 상의할 수 있음을 안내
- 홈에 강제 과제나 성취 점수로 노출하지 않고 `오늘 해볼 것` 카드 또는 별도 `발달·놀이` 화면에서 선택적으로 확인
- 출처, 마지막 검수일, 적용 연령과 한계를 사용자가 열어볼 수 있게 함
- AI가 새 활동이나 기간을 임의 생성하지 않고 ACTIVE guide를 검색·설명하는 데만 사용

---

## 15. AI Chat / Tool Calling 구조

### 15.1 도입 조건

다음이 먼저 완료되어야 한다.

- metric semantics와 analytics unit test 안정화
- data completeness를 tool 결과에 포함
- 임상/의료 답변 금지·에스컬레이션 정책
- 최소 30~50개 대표 질문의 golden evaluation
- provider의 최신 data use/retention 약관 재검토
- 부모가 어떤 데이터가 전송되는지 확인하고 동의하는 화면

### 15.2 architecture

대화 화면은 일반적인 메신저 형태로 제공하되 질문 mode를 분리한다.

- **일반 정보로 답변**: HARUWA 저장 기록을 조회하지 않음. 사용자가 대화에 직접 입력한 내용은 `USER_PROVIDED` 문맥으로 사용할 수 있으며 검증된 앱 기록과 구분
- **아이에게 맞춰 답변**: 사용자가 mode와 아이를 명시적으로 선택한 경우에만 선택한 한 아이의 최소화된 나이·기간·집계값을 전송

새 대화는 기본적으로 `일반 정보로 답변` 범위에서 시작하고, 앱 기록 context가 필요한 질문에는 전송할 항목을 먼저 보여준다. 단, 응급·위험 가능성이 있는 질문은 모드 선택보다 검수된 UI Safety Card와 현지 연락 경로를 우선 표시한다. 상세 thread·snapshot·도구 경계는 [`v0.4-ai-design-ko.md`](v0.4-ai-design-ko.md)를 따른다.

```text
User question
 → AI Gateway
    ├─ Auth/family authorization
    ├─ date-range resolver
    ├─ safety pre-check
    ├─ PII minimizer
    └─ provider-neutral tool definitions
         ↓
      Model requests tool
         ↓
      Application Service (read-only)
         ↓
      typed result + provenance + completeness
         ↓
      Model structured response
         ↓
      output validation / safety post-check
         ↓
      UI: answer + used data + limitations
```

### 15.3 초기 tool allowlist

서버는 매 요청마다 불변 thread와 권한에서 한 아이를 bind한 요청 단위 문맥을 만들며, 모델에 노출하는 tool에는 `baby_id` 인자를 제공하지 않는다. GENERAL thread에는 아이 기록 tool 자체를 제공하지 않는다.

```text
getBabyContext()
  → ageHours, gestationalContext, feedingMethod, timezone

getEvents({ types, from, to, limit, cursor })
  → redacted typed events; note 제외가 기본

getMetrics({ metricKeys, from, to })
  → server/application layer가 계산한 값

comparePersonalBaseline({ metricKey, currentWindow, maxWindows })
  → current, median, delta, sample count

getReferenceComparisons({ metricKeys, at })
  → reviewed active rules only

getDevelopmentGuides({ ageDays, adjustedAgeContext, categories, locale })
  → reviewed active guide content + source/version/safety notes

getInsights({ from, to })
  → deterministic candidates only

getHospitalReportData({ from, to })
  → objective structured summary
```

초기에는 write tool을 제공하지 않는다. “어제 10시에 소변 기록해줘”는 AI가 아니라 deterministic natural-language record parser를 별도 설계한 뒤 확인 화면을 거치게 한다.

### 15.4 provider abstraction

추상화는 거대한 framework가 아니라 작은 boundary면 충분하다.

```text
AIProvider.generate({
  systemPolicy,
  messages,
  tools,
  responseSchema,
  store: false,
  maxToolRounds
}) → ProviderResponse
```

provider adapter가 담당할 것:

- function/tool schema 변환
- tool call ID와 result round trip
- streaming event 정규화
- refusal/error 정규화
- token usage
- provider retention option

application이 담당할 것:

- 날짜 해석
- 권한
- metric 계산
- tool 실행
- PII 제거
- 안전 정책

### 15.5 비식별 context

보냄:

```json
{
  "ageHours": 120,
  "gestationalContext": "TERM",
  "feedingMethod": "MIXED",
  "window": { "hours": 24 },
  "metrics": {
    "recordedFeedingCount": 8,
    "recordedUrinationCount": 5,
    "urinationBaselineMedian": 7,
    "baselineSamples": 4
  }
}
```

기본적으로 보내지 않음:

- 이름과 정확한 생년월일
- 주소, 병원명, 보호자 연락처
- 사진
- free-text note
- vaccine lot number
- 전체 raw history
- provider에 저장된 conversation state

### 15.6 답변 schema

```text
answer
evidence[]
  factId, metricKey, value, unit, window, sourceType
limitations[]
referenceSources[]
safetyAction: NONE | FIXED_GUIDANCE_REQUIRED
```

모델이 임의의 수치를 만든 경우 schema validation만으로 탐지할 수 없다. 서버는 current, baseline, difference, change percent 같은 허용된 파생값까지 fact로 계산한다. post-check는 raw 숫자뿐 아니라 `절반`, `두 배`, `평균보다` 같은 파생 의미도 fact와 대조하고, 불일치하면 재생성 또는 답변 차단한다.

### 15.7 safety policy

- 진단·확률·치료 지시 금지
- 응급 징후 질문은 고정된 지역별 상담/응급 안내를 우선 표시
- 고정 안전 안내의 기준·숫자·연락 문구는 LLM 문장이 아니라 versioned UI Safety Card 원문으로 표시
- “정상”, “안전”, “걱정할 필요 없음” 같은 확정 표현 제한
- 기록이 불완전하면 그 사실을 첫 문단에 명시
- 외부 web search를 임의로 허용하지 않음. 임상 정보는 reviewed reference tool만
- prompt injection이 note에 들어 있어도 note는 instruction으로 취급하지 않음
- 최대 tool round, 기간, event 수 제한
- 질문과 tool call에 감사 로그를 남기되 raw provider payload는 최소화

### 15.8 provider 추천

v0.4 family beta는 **OpenAI Responses API foreground + `store:false`**를 첫 adapter 후보로 두고, `gpt-5.6-luna`로 제한된 fact plan을 만들고 `gpt-5.6-terra` `medium`으로 검증된 bundle 기반 최종 답변을 만드는 조합에서 평가를 시작한다. provider-managed conversation state와 background mode는 사용하지 않는다. 한국어·일본어 30~50건 eval, 소아과 의료인이 검수한 일본 Safety Card, 동의와 비용 kill switch가 모두 준비되기 전에는 실제 가족 기록으로 활성화하지 않는다.

가족 beta에는 AI field application-level 추가 암호화를 넣지 않고 RLS·server-only 접근·TLS·최소 context·raw payload logging 금지·90일 삭제를 적용한다. 공개 서비스, 사용자 확대, AI export·보관 연장 또는 provider 변경 전에는 envelope encryption 필요성을 재검토한다. 질문 1,500자, 최근 완료 8 turn 또는 8,000 input token, 표시 답변 600 token, 사용자 15 turn/일·가족 25 turn/일, 월 15달러 application kill과 20달러 provider hard spend limit을 초기 상한으로 둔다.

HARUWA가 fine-tuning하지 않는 것과 provider가 요청을 저장·학습에 사용하는 것은 별개다. 실제 activation 직전 공식 계약·문서에서 학습 사용 금지, abuse log를 포함한 보존 기간, zero/limited retention 조건, subprocessors, 전송 지역과 raw health record가 운영 log에 남지 않는 구성을 다시 확인해야 한다. 상세 결정과 activation 조건은 [`ADR 0019`](../decisions/0019-ai-provider-security-safety-and-cost-boundary.md)를 따른다.

Gemini는 Paid Service adapter 후보로 유지한다. 무료 tier는 일본에서 민감정보 전송 용도로 사용하지 않는다. 공급자·모델명은 configuration으로 두되, 같은 prompt가 모델마다 동일하게 안전하다고 가정하지 않고 provider별 eval을 통과시킨다.

---

## 16. Offline / Realtime 전략

### 16.1 “offline-first”의 정확한 의미

v0.1의 보장은 다음이다.

> 이미 로그인하고 아기를 설정한 기기에서는 네트워크가 없어도 핵심 기록을 만들고, 보고, 수정할 수 있다. 네트워크가 돌아오고 앱이 실행되면 서버와 동기화할 수 있다.

보장하지 않는 것:

- 앱을 완전히 닫은 동안 iOS가 자동 sync
- 아직 로그인하지 않은 새 기기에서 offline 시작
- 기기 저장소를 사용자가 지운 뒤 로컬 기록 복구
- 충돌을 항상 자동 병합

### 16.2 local tables

로컬 DB는 `userId + familyId` scope로 분리한다. 계정 전환 시 다른 scope의 row를 query할 수 없게 repository 경계에서 강제한다.

```text
local_care_events
local_feeding_segments
local_mutations
  id, entityId, operation, payload, baseVersion, createdAt, attempts, lastError
local_sync_state
  babyId, lastPulledUpdatedAt, lastPulledId, lastSuccessfulSyncAt
local_conflicts
local_app_state
  activeBabyId, activeTimer, deviceId
```

### 16.3 push/pull algorithm

1. local transaction에서 event와 mutation을 함께 기록
2. 온라인이면 즉시 push 시도
3. pending mutation을 생성 순서대로, entity별 직렬 처리
4. server compare-and-swap
5. ACK 시 pending 제거와 server version 반영
6. `(updated_at, id)` cursor 이후 remote changes pull
7. pending local edit가 없는 remote row는 적용
8. pending local edit가 있으면 version 비교 후 conflict 생성

### 16.4 sync trigger

v0.1은 다음 계기에서 push/pull한다.

- 앱 시작 또는 로그인/session 복구 후
- `online` event
- `visibilityState`가 visible로 전환
- 로컬 기록·수정·삭제 직후 즉시 push하고 ACK 뒤 incremental pull
- 사용자의 `지금 동기화` 탭
- 앱이 foreground/visible인 동안 30초 간격의 저부하 incremental polling
- 실패한 요청은 앱이 visible인 동안 exponential backoff로 재시도

가족 dogfood에서 계속 열린 기기에 다른 부모의 수유 종료가 남지 않는 문제가 확인되어 v0.1에 30초 foreground polling을 추가했다. hidden 상태에서는 polling하지 않고, in-process promise와 family Web Lock으로 중복 실행을 막으며 기존 backoff·pass당 25 entity 제한을 적용한다.

v0.2에서는 Realtime을 “변경됨” 신호로 사용해 incremental pull을 실행한다. 연결 누락 복구는 앱 시작·포커스·온라인 복귀 pull과 저빈도 foreground polling이 담당하며, 측정 결과에 따라 polling을 보조 또는 대체한다.

Background Sync API는 progressive enhancement로만 사용할 수 있고 correctness의 필수 조건이 아니다.

### 16.5 service worker

service worker 책임을 작게 유지한다.

- hashed static asset cache
- offline navigation용 최소 app shell
- 새 version 감지와 안전한 update prompt
- API response를 무분별하게 cache하지 않음
- health data HTML/JSON을 Cache Storage에 저장하지 않음

데이터 offline은 service worker cache가 아니라 IndexedDB가 담당한다. Next.js 공식 PWA 가이드는 Serwist를 한 옵션으로 들지만 현재 webpack 설정을 요구하므로 Next 16/Turbopack과 조합을 구현 직전에 검증한다. 호환성이 불안하면 작은 명시적 service worker를 사용한다.

앱·로컬 DB update 규칙:

- 모든 Dexie 변경은 명시적인 schema version과 forward migration을 가짐
- 기존 row를 지우고 다시 시작하는 migration 금지
- migration은 transaction 안에서 실행하고 실패하면 이전 schema/data를 유지
- pending mutation이 있는 fixture로 매 migration을 test
- migration 실패 시 IndexedDB를 자동 초기화하지 않고 retry, 암호화 backup export, 지원용 오류 code를 제공
- active timer·local write·migration 중에는 새 service worker를 강제 activate하지 않고 안전한 시점에 update 요청

### 16.6 Realtime

v0.2 기능이다. v0.1의 데이터 model, cursor, conflict 처리에는 연결 지점을 미리 두되 subscription은 활성화하지 않는다.

Realtime payload를 직접 UI 상태로 사용하지 않는다.

```text
Realtime says “baby X changed”
 → incremental pull
 → version/conflict 처리
 → IndexedDB update
 → reactive UI update
```

이 방식은 missed message, reconnect, out-of-order 전달에도 pull cursor로 복구할 수 있다.

### 16.7 데이터 손실 방지

- `navigator.storage.persist()` 요청과 결과 기록
- pending count를 홈에 조용하지만 명확하게 표시
- 24시간 이상 sync되지 않으면 눈에 띄는 안내
- sign-out 전에 pending mutation 경고
- pending mutation이 있으면 먼저 sync 재시도 또는 암호화 backup을 선택하게 하고 조용히 폐기하지 않음
- sign-out 완료 시 현재 `userId + familyId` scope의 IndexedDB 건강정보와 session을 삭제; 단순 앱 종료에서는 유지
- 로컬 데이터 지우기 전에 export와 재확인
- schema version, 생성 시각, family ID, checksum을 가진 versioned JSON을 AES-GCM으로 암호화한 `.haruwa-backup`을 기본 export
- Web Crypto 기반 KDF의 salt·iteration parameter와 cipher IV를 file header에 versioning하되 이름·출생일·event payload는 평문 header에 넣지 않음
- 비밀번호를 잊으면 복원할 수 없음을 생성·복원 화면에 표시하고, 사용자가 명시적으로 선택한 경우에만 노출 경고 후 plain JSON 제공
- owner만 backup restore를 시작할 수 있으며 decrypt 후 schema/checksum/대상 family를 검증하고 변경 preview를 표시
- 같은 UUID는 idempotent하게 처리하고, server의 더 최신 version이나 tombstone을 backup이 자동 덮어쓰지 않음
- 정기 restore fixture와 실제 복원 test 없이는 export 기능을 `backup 완료`라고 표시하지 않음
- 실사용 의존도가 높아지면 Supabase Pro 자동 백업을 유료 전환의 우선 이유로 평가

---

## 17. Security / Privacy

### 17.1 위협 모델

- 잘못된 가족이 다른 아기 데이터 조회
- 브라우저에 노출된 service role key
- 초대 링크 탈취
- 기기 분실 또는 공유 기기
- XSS가 IndexedDB와 auth token 탈취
- 로그·analytics·error tracker에 health data 노출
- AI provider에 과도한 context 전송
- 병원 PDF/공유 링크의 장기 노출
- 삭제 event가 다른 기기에서 부활

### 17.2 필수 통제

- 모든 data table에 RLS와 policy test
- service role server-only
- OTP/magic link의 redirect allowlist
- 초대 token hash, 짧은 만료, 1회 사용
- Content Security Policy와 third-party script 최소화
- user note를 plain text로 처리, HTML render 금지
- production log에서 request body, note, baby profile redaction
- 외부 analytics는 기본 미사용. 필요 시 event name만, 건강 값 미전송
- HTTPS, secure cookie, 짧고 회전 가능한 session 정책
- dependency update와 secret scan
- export/PDF는 명시적 사용자 action으로만 생성

### 17.3 local privacy

IndexedDB application-level encryption은 열쇠 관리가 필요하고 XSS를 막지 못하므로 “암호화” 체크박스를 위해 서둘러 추가하지 않는다. 초기에는 다음을 명시한다.

- 개인 잠금 기기 사용 권장
- shared device에서 sign-out/로컬 데이터 삭제 제공
- backup은 암호화 `.haruwa-backup`을 기본으로 하고 plain JSON은 민감정보가 그대로 보이는 advanced export로 취급
- 앱 전환기 preview에서 민감 수치 흐림 옵션 검토
- 향후 네이티브 전환 시 Keychain/Keystore 기반 local encryption

### 17.4 일본 개인정보 고려

가족 개인 사용 단계와 공개 서비스 단계의 법적 의무는 다르지만, 건강 관련 기록은 매우 민감한 정보로 취급해야 한다. 공개 서비스 전에 일본 개인정보보호법(APPI), 아동 데이터, 해외 이전, 위탁처, 보유 기간, 삭제·열람 절차에 대한 법률 검토가 필요하다. 병력·건강검진 등은 일본 개인정보보호위원회 자료에서 `要配慮個人情報`로 다뤄진다. 이 앱이 의료기관이 아니더라도 동일한 수준의 주의를 설계 기준으로 삼는다.

### 17.5 보존과 삭제

- 가족 owner가 전체 export 가능
- 사용자/아기 삭제는 즉시 hard delete보다 grace period를 둔 archive
- event tombstone은 모든 기기에 전파된 뒤 정책에 따라 purge
- AI chat은 기본 로컬, opt-in server 저장 시 retention 설정
- PDF는 영구 public URL 금지; 짧은 만료 signed URL 또는 device-local share

### 17.6 의료 안전 UX

- 앱의 목적과 한계를 onboarding, insight detail, AI, hospital report에 일관되게 표시
- 일반 disclaimer를 모든 화면에 반복하지 않고, 판단이 개입하는 지점에 정확히 배치
- 안전 징후 문구와 지역 연락처는 clinician/legal review 후 배포
- reference와 safety content에 마지막 검토일 표시

### 17.7 공개 서비스의 이용약관과 콘텐츠 책임 경계

발달·놀이 tip과 AI에는 “일반적인 정보이며 의료진의 진단·치료를 대체하지 않는다”는 목적과 한계를 명확히 알린다. 다만 이용약관의 `어떠한 책임도 지지 않는다`는 포괄적 면책만으로 안전·법적 책임을 대신할 수 있다고 가정하지 않는다.

- 일본 공개 전 일본 변호사 또는 관련 전문가에게 이용약관·개인정보처리방침·의료기기 해당 가능성을 검토받음
- 소비자에게 발생한 손해에 대한 사업자의 모든 책임을 일괄 배제하는 문구는 사용하지 않음
- 앱 내부 문구, store 설명, 광고가 모두 `기록·일반 정보·부모 보조` 목적과 일치해야 함
- 진단, 질병 위험 예측, 치료 결정, 자동 triage를 제품 효능으로 주장하지 않음
- tip은 source·version·reviewer·검수일·안전 조건을 가지고 수정/비활성화할 수 있어야 함
- 중대한 오류를 발견하면 해당 콘텐츠를 즉시 비활성화하고, 이미 본 사용자에게 수정 사실을 알릴 수 있는 이력과 공지 경로를 마련
- 짧은 화면 안내와 전체 이용약관을 분리하되, 중요한 제한은 약관 안에만 숨기지 않음
- 공개 직전 실제 기능과 표현을 기준으로 일본 후생노동성의 프로그램 의료기기 해당성 guidance를 다시 대조

---

## 18. 프로젝트 디렉터리 구조

처음부터 `apps/mobile` 빈 폴더를 만들지 않는다. domain/analytics 경계만 package로 분리한다.

```text
baby-health/
├─ apps/
│  └─ web/
│     ├─ app/
│     │  ├─ (auth)/
│     │  ├─ (app)/
│     │  │  ├─ home/
│     │  │  ├─ timeline/
│     │  │  ├─ record/
│     │  │  ├─ analysis/
│     │  │  └─ more/
│     │  └─ api/
│     ├─ components/
│     ├─ features/
│     │  ├─ feeding/
│     │  ├─ diaper/
│     │  ├─ timeline/
│     │  ├─ sync/
│     │  └─ hospital/
│     ├─ lib/
│     └─ public/
├─ packages/
│  ├─ domain/
│  │  ├─ events/
│  │  ├─ baby/
│  │  ├─ units/
│  │  └─ time/
│  ├─ analytics/
│  │  ├─ metrics/
│  │  ├─ baseline/
│  │  ├─ insights/
│  │  └─ __tests__/
│  ├─ data-access/
│  │  ├─ local/
│  │  ├─ remote/
│  │  ├─ sync/
│  │  └─ mappers/
│  ├─ clinical-reference/
│  └─ ai/                    # v0.4 전에는 interface만 만들지 않아도 됨
├─ supabase/
│  ├─ migrations/
│  ├─ seed/
│  └─ tests/
├─ docs/
│  ├─ product/
│  ├─ metrics/
│  ├─ clinical-sources/
│  └─ decisions/
├─ e2e/
├─ package.json
├─ pnpm-workspace.yaml
└─ README.md
```

각 feature에서 `components/hooks/services/types`를 기계적으로 반복하지 않는다. 실제 파일이 생길 때만 하위 폴더를 만든다.

---

## 19. 단계별 구현 계획

### Phase 0 — 결정 고정과 prototype (2–4일)

산출물:

- HARUWA 브랜드 표기 고정, 한국어·일본어 전체 UI와 일본어 병원용 copy key 초안
- 여러 아이의 추가·전환·오기록 수정 prototype
- Home/Timer/Timeline clickable low-fi prototype
- 실제 iPhone에서 한 손 tap test
- metric glossary v1
- threat model과 RLS policy matrix

Exit criteria:

- 소변 기록 1 tap
- 모유 시작 2 taps 이내
- 3초 안에 common action 완료
- 부모 2명이 flow를 설명 없이 수행

### Phase 1 — Local record core (1주)

- pnpm workspace와 web app
- domain types, UUIDv7, time/units
- Dexie schema
- 모유 timer, bottle, diaper
- active timer의 Screen Wake Lock progressive enhancement와 상태 표시
- Home quick actions, snackbar undo
- Timeline, edit/delete
- analytics 24h counts
- Vitest boundary tests

Exit criteria:

- 비행기 모드에서 생성/조회/수정/삭제
- app background/foreground 후 timer 오차 1초 이내
- wake lock 성공·거부·자동 해제·visible 복귀를 모두 simulation하고 어떤 경우에도 timer 원본이 유지
- 새벽 사용 시 modal 없이 주요 흐름 완료

#### Phase 1 구현 상태 — 2026-08-26

완료:

- Dexie schema v1: babies, care events, feeding details/segments, diaper details, app state, 향후 sync용 local mutations
- 첫 아이 등록과 여러 아이 추가·전환, 아이별 기록 query 분리
- 분유 `0ml`/`양 모름` 구분, 기저귀 소변·대변 결합, 소변·대변 양 분리와 대변 색상·상태 수정
- timestamp segment 기반 모유 timer, 좌우 전환·pause·resume·finish, reload 후 active timer 복구, 종료 기록의 side·분·초·구간 수동 보정
- Screen Wake Lock progressive enhancement와 실패 시에도 timestamp 원본 유지
- timeline 수정, 다른 아이로 이동 재확인, soft delete와 snackbar restore
- 실제 local event 기반 최근 24시간 수유·소변·대변 집계
- fake-indexeddb 기반 repository 경계 test와 실제 browser flow 검증

Phase 1 종료 전에 남은 실기기 검증:

- iPhone 17·Galaxy Z Flip7의 비행기 모드 create/read/update/delete
- background/foreground timer 오차와 Wake Lock 성공·거부·자동 해제·visible 복귀 matrix
- IndexedDB persistence 요청과 저장 공간 제거 상황 안내

Supabase 인증·부모 간 sync·backup은 계획대로 Phase 2 범위이며 현재 local write의 성공 조건에 포함하지 않는다.

### Phase 2 — Auth, remote sync, PWA (1주)

- Supabase schema/migrations/RLS
- 이메일 6자리 OTP와 지속 session
- family/baby onboarding
- 이메일 지정 1시간 초대 code, owner 이전 OTP, 로그아웃 local purge
- push/pull queue, conflict UI
- manifest, service worker, install guide
- E2E offline/online test
- 암호화 `.haruwa-backup` export/restore, 명시적 plain JSON advanced export와 restore fixture

Exit criteria:

- 사용자 A가 B 가족 데이터를 읽지 못하는 RLS test
- offline 20개 event가 재접속 후 중복 없이 sync
- 삭제가 두 기기에 전파
- 30일이 지난 삭제 payload를 제거한 뒤에도 오래된 기기의 같은 UUID 재삽입을 거부
- export한 JSON을 빈 test family에 복원했을 때 event 수와 checksum 일치
- 새 배포 후 pending data 손실 없이 SW update

#### Phase 2 구현 상태 — 2026-08-26

코드·migration 완료:

- 이메일 6자리 OTP 입력 화면, Supabase 지속 session, 최초 owner 가족 생성
- 로그인 전 `local-family` 기록을 실제 family UUID scope로 한 번만 이전하는 IndexedDB v2 forward migration 경계
- profiles, families, family_members, babies, care events, feeding/diaper detail·segment schema와 constraint·index
- public health table 전체 RLS, anon 권한 회수, 가족 membership과 version을 확인하는 원자적 sync RPC
- pgTAP의 unrelated family read/write 차단 test
- IndexedDB mutation을 entity별 coalesce하여 push하고 `(updated_at, id)` cursor로 pull하는 foreground sync
- 앱 시작·online·visible·local write·수동 실행 trigger, 상태·pending·conflict 표시, pending 보호 로그아웃과 scope purge
- Supabase 환경 변수가 없을 때 기존 local-only 모드 유지
- Supabase 공개 signup을 끄고 서버 허용목록 owner 또는 유효한 이메일 초대가 있는 parent만 최초 Auth user 생성·OTP 발송
- owner가 이메일을 지정해 발급하는 1시간 일회용 초대 code, HMAC 이메일 일치 검증, 원자적 parent membership 수락

#### 장애 복구 보강 — 2026-08-27

- Supabase 장애로 Auth와 family 조회가 불가능해도 `/rescue`에서 Dexie의 모든 scope와 관련 table을 직접 읽을 수 있다.
- 기기 구출 파일은 PBKDF2-SHA-256으로 비밀번호 key를 만들고 AES-256-GCM으로 암호화한 version 1 `.haruwa-backup`이다. 로그인 session, Supabase key와 SMTP secret은 포함하지 않는다.
- 아이폰 Web Share와 일반 browser download를 모두 지원하며, iPhone 17·Galaxy Z Flip7에서 각각 파일을 확보한 뒤 기존 remote project를 폐기하는 운영 순서를 적용한다.
- 빈 owner family에서 암호화 파일을 기기 안에서 복호화하고 아이별 기록 수를 preview한 뒤 선택 복원할 수 있다. 예전 family ID·mutation·sync state·conflict는 복사하지 않고 새 family scope와 `CREATE` queue로 재구성하며, 오래된 진행 중 타이머는 backup 시각에 종료한다.
- restore queue는 25개 entity 단위의 순차 batch로 동기화하고, 빈 대상 검증과 선택 복원 fixture를 자동 test한다. 두 기기 backup 사이의 중복 병합과 별도 checksum manifest는 후속 항목이므로 이 경로는 현재 **빈 family 단일 backup 복원**으로 한정한다.

원격 연결 완료:

- HARUWA 전용 Tokyo Supabase project 생성, migration과 원격 RLS 적용 검증
- Vercel `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 설정
- Gmail custom SMTP와 한국어/일본어 6자리 OTP 실메일 검증
- Vercel Production에 server-only invite HMAC secret 설정, `family_invites` RLS와 수락 RPC 원격 적용 검증

Phase 2 후속 항목:

- owner 이전, conflict 선택 UI, cross-device backup 병합·checksum manifest, service worker update 보호

### Phase 3 — 가족 dogfood v0.1 (최소 7일)

- 실제 부모 2명이 매일 사용
- tap 수, 수정률, sync delay, 실패율을 민감정보 없이 측정
- 하루 1회 짧은 feedback
- 기능 추가보다 입력 friction 수정

승격 기준:

- 핵심 event의 90% 이상이 5초 안에 기록
- local write 실패 0
- 중복/유실 0
- 7일 중 6일 이상 지속 사용

### Phase 4 — v0.2 이해와 병원 공유 (1–2주)

- 수면 시작·종료·수정과 24시간 요약
- 개인 baseline median과 `USABLE / DEGRADED / UNKNOWN` 데이터 품질
- metric별 versioned threshold와 minimal insight
- 체중, 체온, 특이사항
- Hospital mode와 print CSS/PDF; 자유 메모 기본 숨김과 명시적 포함
- 사람이 읽는 CSV 내보내기
- Realtime invalidation과 missed-message incremental pull
- Realtime 적용 후 30초 foreground polling의 유지·완화·대체를 부하 측정으로 결정
- 야간 테마와 accessibility pass

Exit criteria:

- 모든 insight 숫자가 raw event 재계산과 일치
- 병원 화면을 10초 안에 열 수 있음
- print/PDF에 기간, timezone, 생성시각, 데이터 한계 포함

### Phase 5 — v0.3 검수 콘텐츠와 Clinical reference (별도 검토 일정)

- source ingestion workflow
- reference schema/admin process
- clinician-reviewed first reference set
- 월령별 발달·상호작용·놀이 guide schema와 editorial workflow
- 일본 대상 source를 우선 검토한 소규모 guide card set; 적용 연령·교정 연령·안전 문구·검수일 포함
- rule matcher와 provenance UI
- conflict/expired source states
- regression fixtures

Exit criteria:

- active rule 100%에 source와 reviewer 존재
- 잘못된 age/feeding context에는 comparison 없음
- 과거 report의 reference version 재현 가능

### Phase 6 — v0.4 AI (1–2주 + safety review)

- provider-neutral boundary와 OpenAI adapter 1개
- OpenAI Responses API `store:false`, Luna planner/Terra answer 후보와 provider별 versioned eval
- ChatGPT 형태의 대화 화면과 새 대화/대화 목록/추천 질문
- `일반 정보로 답변`과 `{아이 이름}에게 맞춰 답변` mode 분리, 일반 mode에서는 HARUWA 저장 기록 조회 금지
- 검수된 발달·놀이 guide 검색 tool과 답변 출처 표시
- read-only tools
- PII minimizer
- structured answer와 numeric grounding check
- safety pre/post processing
- golden eval, adversarial prompt, provider failure UI
- 부모 opt-in
- 질문·문맥·출력·timeout·일일 turn·동시성·월 비용 상한과 AI 전용 kill switch

Exit criteria:

- 대표 질문의 수치 정확도 100%
- 허용되지 않은 raw field가 provider payload에 없음
- 진단·치료 지시 평가 실패 0
- provider failure가 기록 기능을 방해하지 않음
- 소아과 의료인이 검수한 일본 Safety Card와 한국어·일본어 문구가 없으면 production feature flag가 켜지지 않음
- 월 application/provider 비용 상한에 도달해도 기록·IndexedDB·Supabase 동기화는 계속 동작

### Phase 7 — 공개 가능성 평가

- 법률/개인정보/의료 안전 검토
- 이용약관의 책임 제한 조항과 프로그램 의료기기 해당성에 대한 일본 전문가 검토
- APPI 기준 개인정보처리방침, 동의, 열람·정정·삭제·보존 기간과 해외 이전 고지
- 운영자 admin, audit, backup, incident response
- Vercel/Supabase 유료 plan과 SLA
- support와 data deletion 절차
- device last-seen/강제 full resync와 최소 tombstone의 최종 purge 정책
- 한국 KIPRIS·일본 J-PlatPat·스토어·domain의 HARUWA 이름 충돌 확인
- 병원용 일본어 copy의 의료인 또는 원어민 검수
- native 필요성 재평가

---

### 19.1 버전별 보완·대응 등록부

| 버전 | 이번 버전에서 제공 | 의도적으로 보류하고 다음에 대응 |
|---|---|---|
| **v0.1 가족 beta** | 부모 2명 이메일 지정 초대, 여러 아이, 선택 출생 시각, 모유·분유·기저귀, Screen Wake Lock 보조, 잘못 선택한 아이 수정, 앱 시작·복귀·온라인 복구·로컬 변경·수동 실행과 visible 30초 polling 기반 local-first sync, 마지막 성공 시각, 계정별 local 격리·로그아웃 purge, 같은 기록의 실제 수정 시각 우선 수렴과 30일 revision history, 최소 tombstone, 암호화 backup/restore, 홈 오늘/최근 24시간 기록 지표 | owner 이전·Realtime·수면·baseline·의료 reference·AI·공개 서비스 운영 기능 없음 |
| **v0.2 이해와 공유** | 수면, 데이터 품질 상태, metric별 개인 변화 기준, 기록 누락 표시, 체중·체온·특이사항, 일본어 기본 병원 모드, 자유 메모 opt-in, CSV/print/PDF, Realtime invalidation과 누락 복구 pull, 30초 polling 유지·완화 판단 | 정상/비정상 판정과 임상 경고 없음 |
| **v0.3 검수 콘텐츠·임상 reference** | 일본 대상과 적용 조건을 검토한 출처·version·reviewer 기반 reference, 출처 충돌 표시, 과거 report 재현, 월령별 발달·상호작용·놀이 guide와 안전 문구 | 검토되지 않은 rule의 자동 경고와 출처 없는 월령별 조언 금지 |
| **v0.4 AI** | ChatGPT 형태의 대화 화면, 일반 정보/아이 맞춤의 저장 기록 조회 범위 분리, 불변 thread와 요청 단위 아이 bind, 별도 동의, 동일 turn snapshot, 최소·비식별 context, read-only tool, 검수 guide 검색, 답변 출처, provider별 safety eval | 진단·처방·DB write action, 일반 mode의 HARUWA 기록 조회, 모델의 아이 ID 선택, 임의 발달 일정 생성 금지 |
| **공개 제공 전** | APPI/아동 데이터/해외 이전 검토, 책임 제한 조항과 프로그램 의료기기 해당성의 일본 전문가 검토, 약관·개인정보처리방침·계정 삭제, owner 계정 복구와 본인 확인, 운영자 audit와 incident response, 콘텐츠 수정·회수 절차, 자동 backup/SLA, 상업용 hosting, 장기 미접속 기기와 tombstone purge, 브랜드·일본어 의료 문구 검수 | 포괄적 면책 문구, 가족 beta의 수동 owner 복구 가정과 Hobby/Free plan을 그대로 공개 서비스에 사용하지 않음 |

각 보류 항목은 해당 버전 계획에서 다시 검토하며, 앞 버전에서 데이터가 사라지거나 스키마를 다시 설계하지 않도록 ID·event type·detail 확장 지점은 미리 둔다.

---

## 20. Testing Strategy와 품질 기준

### 20.1 테스트 피라미드

- **Pure unit**: 시간, metric, baseline, insight, reference matching — 가장 많음
- **DB/RLS integration**: migration, constraint, policy, concurrency
- **Sync integration**: retry, out-of-order, duplicate, conflict, tombstone
- **Component**: quick action, timer, undo, forms, screen reader label
- **E2E**: 실제 mobile viewport에서 핵심 7 flow
- **Manual device**: 최소 최신 iPhone Safari/PWA와 Android Chrome/PWA

### 20.2 비기능 기준

- local quick action feedback: p95 100ms 이내
- initial usable screen: 보통 모바일 네트워크에서 목표 2초 이내, offline 재실행은 app shell 즉시
- touch target: 최소 44×44 CSS px, 주요 액션 52px 이상 권장
- WCAG 2.2 AA 목표
- status를 색상만으로 전달하지 않음
- reduced motion 지원
- Korean/Japanese 큰 글꼴에서도 내용 잘림 없음
- 200% text zoom에서 기록 가능
- local write가 server network에 의존하지 않음

### 20.3 관측성

민감값 없이 다음만 수집한다.

- local write 성공/실패
- sync queue 길이와 지연 bucket
- conflict/duplicate count
- route error
- app version, OS/browser major

이벤트 종류·양·아기 나이·메모·질문 내용은 일반 analytics로 보내지 않는다.

---

## 21. 확정된 사용자 환경과 남은 질문

### 확정

1. **언어**: 전체 앱에서 한국어/일본어를 부모별로 선택. 첫 사용 추천값은 한국어. 병원 모드는 별도 언어 선택과 일본어 기본값 제공
2. **로그인**: 이메일 6자리 OTP + 지속 session 유지로 확정. 최초 설치, 새 기기, 명시적 로그아웃 또는 session 복구 실패 시에만 재인증
3. **병원 표시 정보**: 아기 이름과 정확한 출생일을 기본 표시. PDF/공유 시 포함 여부 재확인
4. **실사용 기기**: iPhone 17과 Galaxy Z Flip7을 1차 device test matrix로 사용
5. **여러 아이**: DB와 초기 UI 모두 여러 아이를 지원하고 active baby를 전환
6. **기저귀**: 한 event에 소변과 대변을 동시에 선택 가능
7. **기저귀 상세**: 소변 양과 대변 양을 각각 저장
8. **모유 수유**: 좌우를 합쳐 수유 1회, 실제 segment만 원본 저장하고 좌우·전체 합계는 계산
9. **분유**: 섭취량 기본, 준비한 양 선택
10. **타이머**: 아기별 활성 timer 1개. offline 중복은 자동 병합하지 않고 모두 보존한 뒤 사용자에게 해결 요청
11. **출생 정보**: 출생일 필수, 출생 시각 선택. 시각이 없으면 시간 단위 나이와 분석을 제공하지 않음
12. **가족 권한**: v0.1은 `owner`, `parent`만 지원. 둘 다 기록·수정·병원 출력, owner만 가족 관리·전체 backup/삭제
13. **오기록 수정**: 같은 가족의 다른 아이로 event를 옮길 수 있으며 확인과 수정 이력을 남김
14. **수정·삭제**: 수정자·시각·version 기록, 삭제 후 30일 복구. 이후 건강 payload는 제거하고 최소 tombstone은 재삽입 방지를 위해 유지
15. **Offline**: IndexedDB에 먼저 저장한 뒤 서버 동기화
16. **Backup**: 초기 Free + versioned JSON을 암호화한 `.haruwa-backup` export/restore와 복원 test. 경고 후 plain JSON 선택 가능, 사람이 읽는 CSV는 v0.2, 안정화 후 자동 backup plan 검토
17. **병원 메모**: 이름·출생일·객관 수치는 기본 표시하고 자유 메모는 기본 숨김, 사용자가 선택할 때만 포함
18. **데이터 품질**: 실제 감소와 기록 누락을 동일시하지 않고 항상 기록 기준이라고 표현. 품질이 낮은 window는 개인 baseline에서 제외
19. **수면**: 데이터 구조 확장 지점은 처음부터 마련하되 v0.1 UI에서는 제외하고 v0.2에서 구현
20. **제공 범위**: v0.1은 부모 2명의 가족용 비공개 beta. 정식 공개 시 법률·운영·backup·hosting·삭제 절차를 보완
21. **부모 초대**: owner가 이메일을 지정하고 상대가 로그인 후 1시간 일회용 code를 입력. 초대 이메일과 로그인 이메일이 일치해야 하며 새 code 발급 시 이전 code는 즉시 무효화
22. **소유권 이전**: family owner는 1명이며 parent에게 이전할 수 있음. 이전 순간 이메일 OTP를 다시 확인하고 transaction으로 role 교환
23. **기저귀 원탭**: 소변 또는 대변 1 tap 저장 후 snackbar의 `대변도 함께`/`소변도 함께`가 방금 event의 다른 flag를 추가
24. **로그아웃**: pending sync를 먼저 처리하거나 backup하게 하고, 완료 후 해당 사용자·가족 scope의 로컬 건강 데이터 삭제. 앱 종료는 유지
25. **수유 입력 예외**: `0ml`와 `양 모름` 구분, consumed가 offered보다 크면 확인 경고, 수동 좌우 segment 입력, pause 시간 제외
26. **발생 시각**: quick record는 현재 시각, 과거 수정 가능, 5분 초과 미래 입력 금지, `occurred_at`과 `created_at` 분리
27. **앱 업데이트**: versioned Dexie transaction migration, pending mutation fixture test, 실패 시 자동 초기화 금지, active timer/write 중 service worker 강제 교체 금지
28. **화면 켜두기**: active timer 화면에서 Screen Wake Lock을 요청하고 상태 표시. pause/end/숨김 시 해제하며 실패해도 timestamp 기반 timer는 계속 정확하게 기록
29. **Supabase 지역**: project 생성 시 `Northeast Asia (Tokyo) / ap-northeast-1` 선택
30. **아기 등록 입력**: 출생일만 사용자 필수 입력. 표시 이름은 `아기 1` 자동 생성 후 수정 가능하고 다른 프로필 값은 선택/모름
31. **v0.1 화면 범위**: raw 최근 기록과 홈 `오늘` 기본 요약을 노출하고 `최근 24시간` 전환을 제공. baseline·병원 모드·수면·체중·체온은 v0.2, reference는 v0.3, AI는 v0.4까지 숨김
32. **대변 색상**: 9개 언어 독립 code로 원자료만 저장하고 v0.1 자동 판단 없음. 소변 색상은 v0.1 제외
33. **owner 계정 상실**: 가족 beta는 parent의 기록을 유지하고 admin 수동 복구. 공개 전 본인 확인 기반 owner recovery 추가
34. **장시간 수유 확인**: active 수유 30분에 session당 1회 확인, 자동 종료 없음, pause 시간 제외
35. **야간 테마**: v0.1은 `밝게/어둡게` 수동 선택. system 자동 연동과 선택 지속 저장은 v0.1 안정화 backlog
36. **일본어 검수**: 가족 beta는 일본어 가능한 사용자가 병원 label을 1차 검수하고, 임상 reference/공개 전 일본 의료인 검수 별도 확보
37. **v0.1 동기화 범위**: 앱 시작·session 복구·온라인 복귀·화면 복귀·로컬 변경·수동 실행과 visible 상태 30초 polling으로 push/pull하고 마지막 성공 시각 표시. hidden 상태는 polling하지 않고 중복 lock·backoff·pass 상한으로 부하를 제한하며, v0.2에서 Realtime invalidation이 polling을 보조하거나 대체
38. **AI 대화 화면**: v0.4에서 일반적인 chat UI를 제공하되 질문 주제가 아니라 개인 기록 사용 여부를 `일반 정보로 답변 / {아이 이름}에게 맞춰 답변`으로 선택. 일반 범위는 기록을 보내지 않고 아이 맞춤 범위는 사용자가 고른 한 아이의 최소 최신 집계만 읽기 전용으로 전송하며 사용자별·아이별 대화 문맥을 분리
39. **월령별 가이드**: v0.3에서 진단·발달 평가가 아닌 선택형 `해볼 수 있어요` 콘텐츠로 제공. 출처·적용 연령·교정 연령 정책·안전 문구·검수일을 version 관리하고 AI는 ACTIVE 콘텐츠만 사용
40. **공개 서비스 면책**: 일반 정보·비의료 목적을 화면과 약관에 명확히 하되 포괄적 무책임 조항에 의존하지 않음. 실제 기능·광고 문구를 기준으로 일본 소비자계약법과 프로그램 의료기기 해당성을 전문가가 공개 전에 검토
41. **모유 타이머 시작 side**: 홈의 `모유 시작`은 좌/우 선택 sheet를 열고, 부모가 선택한 side로만 타이머를 시작. 임의의 왼쪽 기본 시작 금지
42. **분유 빠른 기록 경계**: 홈의 `분유 기록`은 섭취량 입력 sheet를 열며 `consumed_ml` 또는 `양 모름`의 명시적 선택 전에는 event를 생성하지 않음. 예시값·최근값의 무확인 자동 저장 금지
43. **모유 타이머 사후 보정**: 종료된 기록은 발생 시각과 각 timestamp segment의 side·분·초를 수정하고 구간을 추가·삭제 가능. 합계 field는 따로 저장하지 않고 segment에서 다시 계산하며, 기존 pause 간격은 순서 기준으로 유지. 진행 중 timer는 종료 후 편집
44. **동시 수정 수렴**: 서로 다른 기록은 모두 보존하고 같은 ID는 서버 보정 실제 수정 시각 우선으로 수렴. 같은 시각은 mutation UUID로 결정하며 교체·무시된 값은 30일 revision history에 저장
45. **수유 중 side 전환**: 실행 중 반대쪽을 누르면 즉시 전환. pause 중 반대쪽을 누르면 해당 side로 즉시 재시작하고, 같은 쪽을 누르면 pause 유지. 같은 event의 timer 명령은 호출 순서대로 직렬 처리하며 한국어·일본어로 안내

### 로그인 방식 — 확정 결정과 근거

로그인은 아기 기록 자체에 필요한 것이 아니라, 두 부모가 같은 아기 데이터를 안전하게 공유하고 다른 사람이 접근하지 못하게 하기 위해 필요하다. 한 번 로그인한 뒤에는 session을 기기에 유지하므로 일반적인 사용 때마다 다시 로그인하는 구조는 아니다.

후보는 다음과 같다.

- **이메일 6자리 OTP**: 이메일 주소를 입력하면 일회용 숫자가 도착하고 그 숫자를 앱에 입력한다. 비밀번호가 없고 설치형 PWA 안에서 흐름을 끝낼 수 있다. 대신 새 기기나 session 만료 때 메일을 확인하고 숫자를 입력해야 한다.
- **Magic link**: 이메일에 온 `로그인하기` 링크를 누른다. 숫자 입력이 없어 간단하지만, iPhone에서는 설치된 PWA가 아니라 Safari로 열리거나 Android에서는 다른 브라우저 session으로 열릴 수 있어 사용자가 “로그인은 됐는데 앱에는 반영되지 않은” 것처럼 느낄 가능성이 있다.
- **이메일+비밀번호**: 가장 익숙하다. 메일을 매번 열지 않아도 되지만 비밀번호 생성·분실·재설정 UX와 보안 관리가 추가된다.
- **Apple/Google 로그인**: 버튼 한 번으로 편하지만 Apple과 Google 양쪽 설정, provider 정책, 계정 연결 처리가 추가된다. 가족용 첫 버전에는 구현량이 상대적으로 크다.

**이메일 6자리 OTP**로 확정한다. 이유는 iPhone 17과 Galaxy Z Flip7의 설치형 PWA 안에서 동작이 가장 예측 가능하고, 비밀번호 관리도 필요 없기 때문이다. 정상 사용 중에는 Supabase Auth session과 refresh token으로 로그인 상태를 유지하여 매번 인증번호를 요구하지 않는다.

### 병원 모드에 식별정보를 묻는 이유

병원 화면을 의료진에게 직접 보여줄 때는 이름과 정확한 출생일이 **어느 아기의 기록인지 확인하는 데 유용**하다. 반면 PDF나 메시지로 공유하면 파일이 기기 밖에 남을 수 있어 개인정보 노출 범위가 커진다. 따라서 직접 보여주는 화면에는 기본 표시하고, 공유/export 순간에만 다시 확인하는 절충안을 사용한다.

### 구현 전에 확인하면 좋은 것

- 부모가 함께 받을 수 있는 각자의 이메일 주소 사용 가능 여부
- 병원용 일본어 label의 검수 방법

정확한 OS version은 구현을 시작하기 위한 제품 결정이 아니므로 지금 확인할 필요는 없다. 다만 PWA 설치, IndexedDB persistence, service worker update, 화면 safe area와 키보드 동작은 OS와 browser version에 따라 달라질 수 있어 실제 device test 및 bug report 때 함께 기록한다. Next.js 공식 지원 범위인 Safari 16.4+를 기술 하한으로 하되, 실제 iPhone 17과 Galaxy Z Flip7의 설치형 PWA에서 모든 핵심 flow를 우선 검증한다. Galaxy Z Flip7은 접힌 외부 화면을 MVP 필수 범위로 보지 않고, 펼친 기본 화면에서 우선 검증한다.

Screen Wake Lock 자체는 최신 주요 browser에서 사용할 수 있지만 HTTPS, visible document, 전원·브라우저 정책에 따라 요청이 거부되거나 자동 해제될 수 있다. Apple은 iOS/iPadOS 18.4의 Home Screen Web App에서 Wake Lock 문제를 수정했다고 명시한다. 따라서 `화면 켜두기`는 iPhone 17과 Galaxy Z Flip7에서 별도 검증하되, 지원 여부를 timer 정확성의 필수 조건으로 삼지 않는다.

### 앱 이름

working name은 **HARUWA**로 확정한다.

- 공식 브랜드 표기: `HARUWA`
- 한국어 보조 표기: `하루와`
- 일본어 보조 표기: `ハルワ`
- 한국어에서는 **“아이의 하루와 함께”**라는 의미를 자연스럽게 전달한다.
- 일본어에서는 `ハル`이 봄과 새로운 시작을, `ワ`가 `和`의 조화·연결을 연상하게 한다. 일본어 사전에 있는 합성어의 직역이 아니라 브랜드에 부여한 연상 의미다.
- 한국어 부모용 UI와 일본어 병원 모드 모두 로마자 브랜드 `HARUWA`를 유지하고, 처음 접하는 화면에만 해당 언어의 보조 표기를 함께 표시한다.
- 한국어 tagline 후보: **아이의 하루를 함께 읽다**
- 일본어 tagline 후보: **子どもの毎日を、いっしょに見守る**

이 결정은 구현에 사용할 working name을 고정한 것이다. 정식 공개 전에는 한국 KIPRIS, 일본 J-PlatPat, App Store/Google Play, 주요 domain과 SNS handle을 대상으로 상표·동종 서비스 충돌 여부를 별도로 확인한다.

---

## 22. 주요 결정의 변경 비용 요약

### 지금 바꾸기 쉬움

- baseline 3/5/7일과 mean/median
- chart library
- AI model/provider
- Vercel ↔ Cloudflare
- Zustand/TanStack Query 추가
- sleep/vaccination 출시 순서

### 나중에 바꾸기 중간 비용

- care event + detail table 구조
- diaper 통합 모델
- local-first repository contract
- AI conversation 저장 정책
- hospital report snapshot 형식

### 지금 신중히 고정할 것

- metric semantics와 시간 경계
- UUID/idempotency와 sync conflict 규칙
- RLS family ownership model
- reference provenance/version 구조
- “기록된 값”과 실제 상태를 구분하는 언어
- AI가 raw DB와 write action에 직접 접근하지 않는 경계

---

## 23. 최신 공식 문서 검증 메모

아래 항목은 2026-08-25 기준으로 확인했으며 구현 직전 다시 확인한다.

- [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps): manifest, service worker, Web Push, offline/Serwist 선택지. 문서 갱신 2026-03-25.
- [Next.js installation and browser support](https://nextjs.org/docs/app/getting-started/installation): Node.js 20.9+, Safari 16.4+ 등 현재 지원 범위.
- [Next.js releases](https://nextjs.org/blog): 2026-06 기준 Next.js 16.3 공개.
- [Supabase pricing](https://supabase.com/pricing): Free 500MB database, 1GB storage, 2M realtime messages, 200 peak realtime connections, 자동 backup 미포함, 비활성 project pause.
- [Supabase available regions](https://supabase.com/docs/guides/platform/regions): Japan 대상 project의 specific region `Northeast Asia (Tokyo) / ap-northeast-1`.
- [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp): 기본 SMTP의 제한과 실제 사용자 대상 custom SMTP 권장, provider-neutral SMTP 설정.
- [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security): operation별 policy와 `auth.uid()` 사용 지침.
- [Vercel plans](https://vercel.com/docs/plans) 및 [Vercel pricing](https://vercel.com/pricing): Hobby는 개인·비상업 용도.
- [WebKit Web Push for iOS/iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/): iOS/iPadOS 16.4 홈 화면 웹 앱의 Web Push 지원.
- [Apple Safari 18.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes): iOS/iPadOS Home Screen Web App의 Wake Lock 수정.
- [MDN Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API): visible document, 자동 해제·재요청, HTTPS, 사용자 상태 표시 지침.
- [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/): IndexedDB 등 저장소 quota, eviction, persistent storage.
- [MDN Background Synchronization API](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API): limited availability. Safari/iOS를 correctness 전제로 삼지 않음.
- [Gemini API terms](https://ai.google.dev/gemini-api/terms): unpaid service의 입력/출력 사용과 human review 가능성, 민감·개인정보 제출 금지; paid service의 제품 개선 미사용.
- [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing): free/paid data-use 차이와 현재 model별 비용.
- [Gemini tools/function calling](https://ai.google.dev/gemini-api/docs/tools): custom function calling과 structured outputs 지원.
- [OpenAI API data controls](https://platform.openai.com/docs/models/default-usage-policies-by-endpoint): API 데이터 기본 학습 미사용, 일반 abuse monitoring 최대 30일, `store:false`와 ZDR 조건.
- [OpenAI API pricing](https://platform.openai.com/pricing): 모델별 현재 token 가격. 모델 alias보다 snapshot과 평가 결과를 기준으로 선택.
- [WHO essential newborn care](https://www.who.int/teams/maternal-newborn-child-adolescent-health-and-ageing/newborn-health/essential-newborn-care), [CDC breastfeeding guidance](https://www.cdc.gov/infant-toddler-nutrition/breastfeeding/how-much-and-how-often.html), [NHS breastfeeding/diaper guidance](https://www.nhs.uk/baby/breastfeeding-and-bottle-feeding/breastfeeding-problems/enough-milk/): 초기 clinical source 후보. 자동 rule화 전 현지 적합성과 임상 검토 필요.
- [WHO under-5 movement guideline](https://www.who.int/publications/i/item/9789241550536), [NHS Baby moves](https://www.nhs.uk/best-start-in-life/baby/baby-moves/), [American Academy of Pediatrics newborn behavior](https://www.healthychildren.org/English/ages-stages/baby/Pages/How-Your-Newborn-Behaves.aspx): 월령별 발달·놀이 guide의 초기 source 후보. 활동별 적용 연령과 안전 조건을 일본 대상 자료와 함께 재검수한 뒤 활성화.
- [일본 후생노동성 수유·이유 지원 가이드 자료](https://www.mhlw.go.jp/content/11908000/000488140.pdf): 출생체중·재태기간·영양 방법과 함께 수유 횟수·양, 배설, 활기 등 아이의 상태를 개별적으로 보도록 안내. 단일 metric의 개인 변화 threshold를 임상 정상/비정상 기준으로 사용하지 않는 근거.
- [일본 개인정보보호위원회 의료·개호 Q&A](https://www.ppc.go.jp/files/pdf/02_iryoukaigo_QA_taishouhyou3.pdf): 병력·진료·건강검진 정보 등 `要配慮個人情報` 관련 공식 자료.
- [일본 소비자청 소비자계약법 해설](https://www.caa.go.jp/policies/policy/consumer_system/consumer_contract_act/annotations/assets/consumer_system_cms203_230915_12.pdf): 사업자의 손해배상 책임을 전부 면제하는 조항 등의 무효 범위. 공개 서비스 약관은 별도 법률 검토 필요.
- [일본 후생노동성 프로그램 의료기기 안내](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000179749_00004.html): 프로그램의 표시·설명·광고상 사용 목적과 기능 실패 시 건강 위험 등을 기준으로 의료기기 해당성을 판단하는 공식 안내.

---

## 24. 다음 행동 제안

이 문서의 방향을 승인하면 다음 작업은 전체 앱 코딩이 아니라 **Phase 0 prototype**이다.

1. HARUWA 최종 palette와 app icon 방향 확정
2. Home / Breastfeeding Timer / Timeline 3개 화면의 클릭 가능한 모바일 prototype
3. 실제 iPhone에서 부모 2명의 한 손 사용 테스트
4. 그 결과로 tap 수와 copy를 수정
5. 이후에만 local record core 구현 시작

이 순서를 지키면 기술 아키텍처가 실제 사용성을 대신 결정하는 일을 피할 수 있다.
