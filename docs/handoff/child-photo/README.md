# BebeStat 아이 사진: 로컬 인수인계

**초안입니다. 앱, 자동 마이그레이션, 기능 플래그, Vercel 설정에는 이 브랜치가 변경을 넣지 않습니다. 병합·운영 반영 금지.** 기존 #26의 AI 질문 이미지와는 다른 기능입니다.

## 목표로 한 동작
- 홈에서 아이 이름 옆에 작은 원형 사진(30px). 사진을 밀고 두 손가락으로 확대해 원 안에 들어갈 부분을 선택합니다. 결과만 256×256 JPEG로 저장하며, 서버 후보의 크기 한도는 96 KiB입니다.
- 가족에 연결된 경우 별도 공유 토글 없이 현재 가족에게 보입니다. 후보에서는 가족 소유자만 설정·교체·삭제합니다. 연결하지 않았으면 이 기기에만 저장하며, 나중에 연결돼도 기기 사진을 자동 업로드하지 않습니다.
- 공유 사진과 그 주소를 일반 기록·백업·AI·알림에 싣지 않습니다. 현재 권한을 확인한 앱 응답으로만 읽으며, 캐시에 남기거나 공개 URL을 발급하지 않습니다.

## 파일과 적용 순서

| 파일 | 내용 |
| --- | --- |
| `01-app-v2.patch` | 기준 앱에 홈/CSS와 크롭·기기 저장·가족 API·서버 단위 테스트를 추가하는 v2 후보. |
| `02-cleanup-v3.patch` | v2 위에 적용하는 정리 워커 및 별도 내부 POST 경로. 스케줄/비밀값은 포함하지 않습니다. |
| `child-photo-migration-candidate.sql` | 비공개 버킷, 서버용 사진 권한, 사진 교체·철회·삭제 대기 후보. **확정 운영 SQL이 아닙니다.** |
| `verify-sql.mjs` / `verify-device.py` | 각각 합성 PGlite 검증, 로컬 Chromium 사진 흐름. 원래 머신에만 통하던 경로를 제거했습니다. |
| `SHA256SUMS` | 인수할 산출물의 체크섬. |

기준 커밋: `244288d8f93b6c3f3c1abe9cc2f46c8f31e9aa80` (v0.3.40). **v2는 공유 플래그가 꺼져도 기기 전용 UI가 나올 수 있습니다.** 그래서 패치는 실행 경로 밖에만 보관했습니다. 후속 기기 전용 후보(01c, 11파일, SHA-256 `50d6bf7d5cad9073ca22c5d6c5c41af3a32bb3186d9c4757d4459027c6b240bb`)와 별도의 DB 후보(R1a)는 이전 기록에만 남아 있으며, 그 정확한 파일은 이번 PR에 없습니다. v2/v3를 그 후속본과 동일하다고 보지 마세요. 특히 기기 데이터의 보관·복구·가족 연결 시 수명주기, 기본 OFF, 현재 권한 기준을 최신 코드에 다시 대조해야 합니다.

## 로컬에서 시작

기존 작업트리를 건드리지 말고 새 worktree를 사용하세요. 인수인계 브랜치 체크아웃 후 아래를 실행합니다. **운영 환경 변수를 복사하지 마세요.** 충돌이 나면 강제 적용하지 말고 기준 커밋과 최신 코드의 차이를 비교합니다.

```sh
git fetch origin feature/child-photo-local-handoff
git worktree add --detach ../bebestat-photo-local origin/feature/child-photo-local-handoff
cd ../bebestat-photo-local
(cd docs/handoff/child-photo && shasum -a 256 -c SHA256SUMS)
git apply --check docs/handoff/child-photo/01-app-v2.patch
git apply docs/handoff/child-photo/01-app-v2.patch
git apply --check docs/handoff/child-photo/02-cleanup-v3.patch
git apply docs/handoff/child-photo/02-cleanup-v3.patch
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

기존 GitHub 검사 기준은 Node 22, 기존 후보와 Vercel 프로젝트 기준은 Node 24입니다. Node 24에서 사진 경로를 재검증하고, 병합 전 Node 22 검사와 버전 차이도 확인하세요. 기존 후보는 잠금 파일에서 Sharp `0.35.6`을 간접 사용했습니다. 실제 앱에 올릴 때는 직접 의존성으로 고정하고 lockfile·리눅스 네이티브 실행을 확인해야 합니다.

**기기 전용 브라우저 검사:** 운영 변수 없이 앱을 `npm run dev -- --hostname 127.0.0.1 --port 4155`로 실행합니다. 별도 Python 가상 환경에서 `pip install playwright pillow`, `python -m playwright install chromium` 후 `python docs/handoff/child-photo/verify-device.py`를 실행합니다. 이 테스트는 합성 JPEG만 쓰고 4155 외 요청을 차단합니다. 휴대폰 실기기나 가족 저장소 검사가 아닙니다.

**SQL 빠른 검사:** 별도 임시 디렉터리로 `verify-sql.mjs`와 SQL 파일을 복사한 다음, 그 임시 디렉터리에서 `npm install --no-save --package-lock=false @electric-sql/pglite@0.4.2`, `node verify-sql.mjs`를 실행합니다. 단순 합성 스키마라 실제 Auth·Storage 증거는 아닙니다.

## 이미 확인한 범위

- 이번 인수인계: GitHub 기준 홈/CSS 원본 확인, v2→v3 순서로 정확히 적용(퍼지 없음), 합성 PGlite SQL 검사 통과. 경로를 정리한 Python 검사 파일은 구문 검사를 통과했지만 이번에 Chromium을 새로 돌리진 않았습니다.
- 이전 v2 검증 기록: 정확한 v0.3.40 잠금 파일로 타입 검사, 변경 파일 lint, 서버 단위 테스트 7/7. 실제 Chromium에서 기기 전용 선택·확대·저장·새로고침·취소·교체·삭제, 사진 API 호출 0건. 가족 UI는 가짜 인증·전송에 대한 검사였고 실제 연동이 아닙니다.
- 이전 v3 검증 기록: 정리 워커 9건, 내부 경로 7건, 실제 SDK와 가짜 전송 8건 통과. 별도 합성 Storage 시험에서 퇴역 사진 정리를 확인했으나, 이 브랜치와 같은 앱 전체·같은 버전의 처음부터 끝까지 통과 결과는 아닙니다.

## 다음으로 할 일

1. **원래 의도대로 기본 OFF:** 모든 사진 UI와 서버 경로의 기본 비활성을 분리해 확인하고, 기기용 보관·복구·계정/가족 전환 시 예전 사진이 되살아나거나 업로드되지 않도록 보완하세요. 기존 케어 데이터와의 연결점(아이 보관/삭제, 권한 변경, 백업)은 회귀 검사하세요.
2. **로컬 전용 Supabase 통합:** `supabase/config.toml`과 기존 검사 기준(CLI 2.122.0, PostgreSQL 17)을 확인해 별도 로컬 스택을 사용하세요. 기존 스키마 먼저 적용하고 사진 SQL은 별도 후보로 대조하세요. 테스트 서버 원본은 루프백만 사용하고, 운영 링크·운영 키는 사용하지 않습니다. 앱의 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, 서버의 `SUPABASE_SERVICE_ROLE_KEY`, 기존 `BEBESTAT_INVITE_SECRET`은 **테스트 환경 값으로만** 준비하세요. 정리 POST는 별도 서버 전용 `BEBESTAT_CHILD_PHOTO_CLEANUP_SECRET`을 씁니다. `NEXT_PUBLIC_BEBESTAT_CHILD_PHOTOS_ENABLED=true`는 이 격리 통합 검사에서만 사용합니다.
3. **실제 권한 확인:** 합성 아이·사진과 소유자/같은 가족/다른 가족/비로그인으로 등록·열람·교체를 검증하세요. 탈퇴 또는 권한 회수된 계정의 새 조회에는 사진이 없어야 합니다. 아이 보관·복원과 동시 교체·삭제 뒤에 옛 사진이 되살아나지 않는지, 버킷 비공개·버전 관리 OFF 상태에서 브라우저가 직접 객체를 열람할 수 없는지도 확인하세요.
4. **실제 파일 삭제 확인:** `POST /api/internal/child-photo-cleanup`을 먼저 로컬에서 수동 검증하세요. 빈 큐·활성 사진 유지·퇴역/실패 업로드 제거·일부 실패 후 재시도를 구분합니다. 제거 요청 성공만으로 완료하지 말고, 실제 Storage에서 해당 객체가 없음을 확인한 뒤 DB 작업을 완료 처리해야 합니다. 기존 수유 알림 스케줄을 재활용하거나 `storage.objects`를 SQL로 직접 삭제하지 마세요. 별도 인증된 정리 작업을 연결하고, 사진 기능을 꺼도 퇴역 파일 정리는 가능해야 합니다.
5. **그 다음 운영 준비:** iPhone과 Android 실기기에서 사진 선택·확대, iPhone 원본 형식과 대체 흐름을 확인하세요. 인증·저장·정리와 기본 OFF 검증이 끝난 뒤에만 최종 마이그레이션, 비공개 버킷과 정리 작업, 앱 배포, 기능 활성화를 각각 검토하세요. 이 PR은 그 어느 것도 실행하지 않습니다.

`[skip actions]`는 로컬 인수인계용 초안에서 private CI를 시작하지 않기 위한 것입니다. 필수 검사는 통과했다고 보지 않습니다. [GitHub의 CI 건너뛰기 안내](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs)
