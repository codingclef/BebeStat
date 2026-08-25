# HARUWA

HARUWA(하루와 / ハルワ)는 일본에서 생활하는 한국인 부모가 함께 쓰는 신생아 건강 기록 PWA입니다.

현재 저장소는 Phase 0 클릭형 프로토타입입니다.

- Live prototype: https://haruwa.vercel.app

## 포함된 화면

- Home: 최근 24시간 원자료 요약과 빠른 기록
- Breastfeeding Timer: 좌우 구간, 일시정지, 종료
- Timeline: 기록 종류 필터와 상세 확인
- Settings: 한국어/일본어, 밝게/어둡게 전환

## 실행

```bash
npm install
npm run dev
```

검증:

```bash
npm run typecheck
npm run lint
npm run build
```

## 상태

- 이 단계의 데이터는 브라우저 메모리에만 존재하는 프로토타입 데이터입니다.
- IndexedDB, Supabase, 인증, 원격 동기화는 다음 구현 단계에서 추가합니다.
- 주요 대상 기기는 iPhone 17과 Galaxy Z Flip7입니다.
