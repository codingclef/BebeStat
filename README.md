# HARUWA

HARUWA(하루와 / ハルワ)는 일본에서 생활하는 한국인 부모가 함께 쓰는 신생아 건강 기록 PWA입니다.

현재 저장소는 **Phase 1 로컬 기록 코어**를 구현한 가족용 beta 전 단계입니다.

- Live prototype: https://haruwa.vercel.app

## 현재 구현

- IndexedDB(Dexie) 기반 기기 내 영속 저장
- 여러 아이 등록·전환과 아이별 기록 격리
- 모유 좌우 segment timer, 일시정지, background/새로고침 복구
- 분유 섭취량·양 모름 기록
- 소변·대변 원탭 기록과 같은 기저귀 결합
- 기저귀 양·대변 색상·상태 상세 수정
- 타임라인 수정·soft delete·실행 취소 복구
- 실제 기록 기반 최근 24시간 수유·소변·대변 집계
- 한국어/일본어와 밝은/어두운 화면

## 실행

```bash
npm install
npm run dev
```

검증:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## 상태

- 데이터는 현재 브라우저의 IndexedDB에 저장되며 새로고침과 앱 재실행 뒤에도 유지됩니다.
- 브라우저 데이터 삭제·기기 분실에는 아직 복구할 수 없습니다.
- Supabase, 인증, 부모 간 원격 동기화, 암호화 백업은 Phase 2에서 추가합니다.
- 주요 대상 기기는 iPhone 17과 Galaxy Z Flip7입니다.
