# ADR 0037 — 가족 아이 사진의 기기 IndexedDB 캐시와 격리 규칙

## 대체 범위

이 문서는 [ADR 0036](0036-child-photo-access-and-retirement.md)의 "가족 사진 응답은 캐시하지 않는다"는 클라이언트 표시 규칙 중 **기기 내 전용 IndexedDB 캐시** 부분만 좁은 범위로 대체한다.

다음 규칙은 ADR 0036을 그대로 유지한다.

- 서버 `/api/child-photo` 응답의 `Cache-Control: private, no-store, max-age=0` 헤더와 Service Worker의 `/api` 캐시 제외
- 사진과 사진 경로를 기록 동기화(`localMutations`), 기기 암호화 백업·복원, AI, 알림에 포함하지 않는 원칙
- 보이는 화면에서의 30초 재확인, 45초 lease 만료 시 표시 종료, `hidden`/`pagehide`/`offline` 시 메모리 객체 URL 폐기 및 polling 중단

## 결정

- 가족 연동 모드의 아이 사진은 기기 모드(`deviceChildPhotos`)와 분리된 IndexedDB 전용 테이블 `familyChildPhotoCache` (`[scopeId+babyId]`, Dexie v13 forward-only)에 보관한다. 각 행은 `scopeId`, `actorId`, `babyId`, 서버 `generation`, 검증된 256×256 JPEG `ArrayBuffer`(4B~96KB), `cachedAt`만 저장한다.
- 캐시는 `canRead()`가 참(온라인, 보이는 화면, 비일시정지)일 때만 화면 초기 진입 및 포그라운드 복귀 시 즉시 표시하고, 곧바로 `X-BebeStat-Known-Generation` 헤더로 서버 재확인을 수행한다.
  - 서버가 같은 `generation`으로 `204`를 반환하면 Storage 재다운로드 없이 표시와 45초 lease를 유지한다.
  - 서버가 다른 `generation`으로 `204`를 반환하면(사진 삭제) 캐시를 즉시 삭제하고 표시를 종료한다.
  - 서버가 `401`/`403`/`404`(`PHOTO_ACCESS_DENIED`)를 반환하면 캐시를 즉시 삭제하고 표시를 종료하며 자동 재시도를 중단한다.
  - 일시 오류(`503`/timeout)에서는 기존 `revoke()`와 지수 backoff(`30s → 60s → 120s`)를 유지한다.
- 캐시 격리와 정리는 다음 모든 경로에서 수행한다.
  - 로그아웃(`signOut`, `CareRepository.purgeScope`), `onAuthStateChange`의 `SIGNED_OUT` 및 다른 `actorId` 전환
  - 로컬 범위 승격(`adoptLocalScope`), 아이 보관/삭제(`archiveBaby`), 원격 pull로 보관된 아이 수신(`pullChanges`), 기기 백업 복원(`restoreLocalBackup`)
  - DB 오픈 시 `reconcileFamilyChildPhotoCache`로 존재하지 않거나 보관·범위 불일치·손상된 행 일괄 정리
- 가족 사진 캐시는 `liveQuery` 구독이나 `localMutations` 생성을 만들지 않으며, `generation` 불일치 시 추가 재요청 루프를 유발하지 않는다.

## 이유와 수용하는 트레이드오프

- 홈·설정 화면의 아이 이름과 기록은 로컬 IndexedDB에서 즉시 그려지는 반면, 매 진입마다 네트워크 왕복을 기다리면 사진이 뒤늦게 나타나는 체감 지연이 발생한다.
- 앱이 닫혀 있는 동안 권한이 회수된 경우, 다음 온라인 진입 시 즉시 실행되는 `/api/child-photo` 재확인이 `403`으로 실패(또는 timeout)하기 전까지 짧은 순간 캐시된 사진이 보일 수 있다. 가족 2인 개인 기기 운영 범위에서는 45초 lease와 즉시 재확인·삭제 규칙을 전제로 이 좁은 트레이드오프를 수용한다.
