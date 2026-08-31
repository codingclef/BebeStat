# ADR 0010: service worker는 수동 대기 lifecycle을 유지한다

- 상태: 채택
- 결정일: 2026-08-28
- 적용 버전: v0.1 안정화

## 배경

HARUWA는 기록을 IndexedDB에 먼저 저장하고 수유 타이머도 timestamp 기반 local state로 유지한다. 새 service worker가 설치되자마자 `skipWaiting`과 새로고침을 실행하면 기록 입력·pending sync·활성 타이머 화면을 끊을 수 있다. 반대로 service worker가 없으면 설치형 PWA를 offline에서 다시 여는 최소 app shell도 보장하기 어렵다.

## 결정

1. 별도 PWA framework 대신 `public/sw.js`의 작은 명시적 worker를 사용한다.
2. `/`, `/rescue`, manifest, 앱 icon과 production HTML이 참조하는 `/_next/static/` 해시 asset만 cache한다. worker 설치 시 HTML의 asset 경로를 읽어 첫 offline 재실행 전에 명시적으로 준비한다.
3. navigation은 network-first이며 실패하면 해당 navigation cache 또는 `/` app shell로 fallback한다.
4. `/api`, 외부 origin, Supabase 응답과 건강 기록 JSON은 cache하지 않는다.
5. `skipWaiting`, 자동 `registration.update()`, `controllerchange` 새로고침을 사용하지 않는다.
6. 새 worker는 기존 HARUWA page가 모두 닫힌 뒤 browser 기본 lifecycle로 활성화한다.
7. service worker는 IndexedDB를 열거나 migration·삭제·sync를 실행하지 않는다.

## 결과

- 첫 online 실행과 service worker 준비가 끝난 뒤에는 app shell을 offline에서 다시 열 수 있다.
- worker update가 현재 기록 입력이나 수유 타이머 화면을 강제로 교체하지 않는다.
- 긴 시간 열어 둔 page는 새 worker 활성화가 늦을 수 있지만, navigation은 network-first라 새 app HTML과 해시 asset을 계속 받을 수 있다.
- 강제 update가 필요해지는 공개 서비스 단계에서는 pending mutation·active timer·local write를 확인하는 명시적 사용자 prompt를 별도 ADR로 설계한다.

## 회귀 테스트

- worker와 등록 코드에 `skipWaiting`, 자동 `update()`, 강제 reload가 없는지
- `/api`와 외부 origin을 cache 경로에서 제외하는지
- worker가 IndexedDB 삭제를 호출하지 않는지
- production build에서 `/sw.js`가 제공되고 등록되는지
- service worker가 control한 뒤 네트워크를 끄고 navigation을 다시 해도 app shell과 local IndexedDB 기록이 열리는지
