# HARUWA

HARUWA(하루와 / ハルワ)는 일본에서 생활하는 한국인 부모가 함께 쓰는 신생아 건강 기록 PWA입니다.

현재 저장소는 **Phase 1 로컬 기록 코어**와 **Phase 2 인증·가족 동기화 기반**을 구현한 가족용 beta 전 단계입니다.

- Live prototype: https://haruwa.vercel.app

## 현재 구현

- IndexedDB(Dexie) 기반 기기 내 영속 저장
- 여러 아이 등록·전환과 아이별 기록 격리
- owner 전용 아이 archive, 기록 보존, 마지막 아이·진행 중 타이머 보호
- 모유 좌우 segment timer, 일시정지, background/새로고침 복구
- 분유 섭취량·양 모름 기록
- 소변·대변 원탭 기록과 같은 기저귀 결합
- 기저귀 양·대변 색상·상태 상세 수정
- 타임라인 수정·soft delete·실행 취소 복구
- 실제 기록 기반 최근 24시간 수유·소변·대변 집계
- 한국어/일본어와 밝은/어두운 화면
- 서버 허용목록으로 제한된 Supabase 이메일 6자리 OTP와 지속 session
- 가족별 RLS schema, 원자적 version 비교 sync RPC, pgTAP 격리 test
- IndexedDB mutation queue의 앱 시작·온라인 복귀·화면 복귀·수동 push/pull
- 동기화 상태·대기 건수·충돌 보존, pending 기록 보호 로그아웃
- Supabase 장애 중에도 `/rescue`에서 모든 로컬 범위를 암호화해 내보내는 긴급 기기 백업
- 빈 owner 가족에서 백업 내용을 아이별 기록 수로 미리 확인하고 선택 복원하는 암호화 backup 복구

## 실행

```bash
npm install
npm run supabase:start
npm run dev
```

검증:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run db:test
```

Supabase 환경 변수는 `.env.example`을 복사해 설정합니다. 브라우저에는 URL과 publishable key만 노출합니다. `SUPABASE_SERVICE_ROLE_KEY`와 `HARUWA_INVITE_SECRET`은 최초 Auth user 준비와 가족 초대 Route Handler에서만 사용하며 브라우저 bundle에는 포함하지 않습니다.

가족 beta 배포에서는 Supabase의 공개 signup을 끕니다. `HARUWA_BETA_ALLOWED_EMAILS`의 owner는 최초 가족을 만들 수 있고, 두 번째 부모는 owner가 이메일을 지정해 만든 1시간 일회용 code가 있을 때만 OTP를 요청하고 같은 family에 합류할 수 있습니다.

## 상태

- 기록은 먼저 IndexedDB에 저장되고, Supabase가 설정된 환경에서는 로그인한 가족 DB로 push/pull 됩니다.
- Supabase 환경 변수가 없는 개발·배포 환경은 기존 local-only 모드로 안전하게 동작합니다.
- 원격 프로젝트에 migration을 적용하기 전에는 인증·원격 복구가 활성화되지 않습니다.
- 소유권 이전, cross-device backup 병합, 공개 서비스 운영 기능은 이후 Phase 2 작업입니다.
- 주요 대상 기기는 iPhone 17과 Galaxy Z Flip7입니다.
