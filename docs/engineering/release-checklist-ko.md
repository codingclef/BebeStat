# HARUWA 변경 화면 실기기 확인표

> 목적: 자동 검사가 잡기 어려운 iOS native control, Android PWA, safe area, Flip hinge 문제를 변경 화면 단위로 확인한다.

이 체크리스트는 매번 앱 전체를 다시 시험하라는 뜻이 아니다. `git diff`로 사용자에게 보이는 변경 화면을 먼저 정하고, 영향받는 항목과 기기만 확인한다. 내부 refactor처럼 화면과 입력 동작이 전혀 바뀌지 않은 변경은 자동 검사만으로 충분하다.

## 1. 자동 검사가 먼저 확인하는 범위

- `DateTimeLocalField` 외부에서 `datetime-local`을 직접 만들지 않는지
- 분석 화면이 raw sample 표현인 `n=0`을 노출하지 않는지
- 타임라인이 현지 calendar date로 오늘·어제·날짜를 나누는지
- iPhone 크기의 WebKit과 Flip 접힘 크기의 Chromium에서 가로 overflow가 없는지
- 수면 수정 화면의 날짜 필드가 viewport 안에 있고 높이 44 CSS px 이상인지
- 기록 sheet를 열고 내부 끝까지 스크롤해도 뒤 화면이 움직이지 않으며 닫은 뒤 기존 위치가 복원되는지
- `다른 기록`을 열 때 숫자 키보드가 자동으로 나타나지 않고, 직접 입력하면 활성 입력란이 키보드 위에 유지되는지
- 과거 시·분으로 저장한 측정값이 타임라인의 올바른 현지 날짜와 시각에 표시되는지
- 타임라인의 `전체 / 수유 / 기저귀 / 수면 / 측정 / 특이사항` 필터가 작은 화면에서 잘리거나 page 가로 scroll을 만들지 않는지
- 한국어 밝은 화면과 일본어 어두운 화면의 핵심 흐름이 유지되는지
- 현재 월령의 성장·놀이 홈 카드, 상세 안전 문구, 출처 link가 iPhone WebKit과 Flip Chromium에서 가로 overflow 없이 보이는지
- 성장·놀이 홈 카드를 오늘 그만 보면 다음 콘텐츠가 나오고 같은 도쿄 날짜의 새로고침 뒤에는 유지되며 다음 날짜에는 원래 콘텐츠가 다시 순환 대상에 포함되는지
- `오늘 / 최근 24시간 / 7일` 분석 범위, 흐름·추세 그래프와 체중 0개·1개 진입이 두 모바일 엔진에서 가로 overflow 없이 동작하는지
- 지원 범위를 벗어난 기록이 차트·요약을 오염시키지 않고 `확인 필요`에 아이·종류·시각·현재값·이유와 함께 표시되며, 수정 후 사라지고 같은 queue의 정상 기록은 계속 동기화되는지
- 한국어·일본어 선택에 따라 document 언어가 바뀌고 pinch zoom을 막는 viewport 설정이 없는지
- 수유 구간 분·초와 공통 발생 시각 등 기록 수정 입력란의 글자 크기가 16 CSS px 이상인지
- sheet가 열리면 뒤 화면이 접근성 tree와 Tab 순서에서 빠지고 닫을 때 이전 button으로 focus가 돌아가는지
- production 응답에 CSP, frame/MIME/referrer/device API 제한 header가 있는지
- online에서 한 번 연 PWA가 비행기 모드 재실행 후에도 기존 아이를 표시하고 새 기록을 IndexedDB에 저장하는지
- 젖병 수유의 선택 시간 분·초가 iPhone/Flip에서 잘리지 않고 생성·수정·타임라인에 같은 값으로 표시되는지
- 진행 중 모유 수유에서 앱을 다시 열면 수유 화면으로 복귀하고, 사용자가 직접 홈으로 이동한 뒤에는 홈을 유지하며, 종료 후에는 홈에서 시작하는지
- 1440×900 데스크톱에서 홈·분석·성장·놀이처럼 긴 화면을 앱 프레임 안에서 끝까지 스크롤할 수 있는지

## 2. 변경 화면별 실기기 확인

### 공통

- [ ] 변경 화면이 좌우로 움직이지 않는다.
- [ ] 버튼과 입력 영역이 한 손으로 누를 수 있고 주요 touch target이 44×44 CSS px 이상이다.
- [ ] 화면 하단 내용과 메뉴가 safe area에 가려지지 않으며 불필요한 여백도 생기지 않는다.
- [ ] 키보드·native picker를 열고 닫아도 sheet와 scroll 위치가 깨지지 않는다.
- [ ] sheet에서 keyboard focus가 뒤 화면으로 빠지지 않고 닫은 뒤 시작 button으로 돌아온다.
- [ ] 화면 확대가 가능하고 screen reader 언어가 현재 표시 언어와 일치한다.

### iPhone 17 — Safari와 홈 화면 PWA

- [ ] 한국어와 일본어에서 변경된 제목·라벨이 잘리지 않는다.
- [ ] 수유 구간 분·초를 비롯한 기록 수정 입력란을 누를 때 화면이 자동 확대되지 않고, 사용자가 직접 핀치 확대할 수 있다.
- [ ] 밝은 화면과 어두운 화면에서 입력값·focus·disabled 상태를 구분할 수 있다.
- [ ] 날짜·시간 입력의 표시값, tap 영역, picker에서 돌아온 값이 일치한다.
- [ ] 상단 Dynamic Island와 하단 home indicator safe area가 핵심 동작을 가리지 않는다.
- [ ] 모유 수유 중 다른 앱·홈 화면에 다녀오거나 PWA를 다시 열면 진행 중 수유 화면으로 돌아오고 경과 시간이 이어진다.

### Galaxy Z Flip7 — Chrome과 홈 화면 PWA

- [ ] 펼친 portrait에서 iPhone과 같은 핵심 기능이 동작한다.
- [ ] flex mode 또는 약 344×620 CSS px 높이에서 타이머와 주 동작이 hinge 위쪽의 편한 위치에 있다.
- [ ] Samsung/Chrome native 날짜·시간 입력이 잘리지 않고 값이 왼쪽부터 정상 정렬된다.
- [ ] 접기·펼치기 뒤에 viewport, scroll, 진행 중 타이머가 올바르게 복원된다.

## 3. 변경 종류별 최소 조합

| 변경 | 최소 실기기 확인 |
|---|---|
| 공통 layout, sheet, bottom navigation | iPhone Safari/PWA + Flip Chrome/PWA + 1440×900 데스크톱 브라우저 |
| 날짜·시간·숫자 native input | iPhone Safari + Flip Chrome, 한국어/일본어 |
| 색상·theme | 영향 화면의 밝게/어둡게, 두 기기 중 최소 1대. 공통 token 변경은 두 기기 |
| 문구만 변경 | 영향 언어와 작은 viewport. layout 길이가 달라지면 두 언어 |
| 타이머·background·화면 켜짐 | 두 실제 기기, 잠금·복귀·상대 기기 종료 포함 |
| Web Push 수유 알림 | iPhone 홈 화면 PWA + Flip Chrome PWA, 허용/거절/끄기, 잠금 화면 표시와 해당 아이 복귀 |
| local-only 계산 또는 내부 refactor | 자동 검사. 화면 출력이 바뀐 경우에만 관련 실기기 |
| 성장·놀이 콘텐츠·카드 | iPhone과 Flip의 작은 viewport, 한국어 밝게 + 일본어 어둡게, 외부 출처 link와 펼침 동작 |
| 분석 그래프·체중 변화 | iPhone WebKit + Flip Chromium, 오늘/최근 24시간/7일, 체중 0·1·2개 이상, 밝게/어둡게 |
| 확인 필요한 기록·복구 | iPhone WebKit + Flip Chromium, 현재값·이유 표시, 수정/삭제, 수정 후 목록 제거와 가로 overflow |
| 작성자·젖병 수유 종류·시간 | 부모 두 계정의 상호 동기화, 분유/유축 모유와 선택 시간 생성·수정, 한국어/일본어 타임라인·병원 표기 |
| offline shell·로그인 시작 | online 로그인 후 iPhone/Flip PWA 완전 종료, 비행기 모드 재실행, local 기록 후 online 복귀 동기화 |

## 4. 배포 승인 기록

PR 설명에는 다음만 짧게 남긴다.

- 확인한 기기·브라우저·PWA 여부
- 확인한 화면과 언어·theme
- 확인하지 않은 조합과 그 이유
- 발견한 차이와 후속 issue

자동 Playwright는 실제 Safari/Chrome UI나 물리적 hinge를 완전히 대체하지 않는다. 반대로 실기기 확인만으로 계산·문구 계약과 지속적인 회귀를 보장할 수도 없으므로 둘을 함께 사용한다.
