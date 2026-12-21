# ADR 0038 — 가족 부모(`owner`, `parent`) 모두의 아이 사진 편집 허용

## 대체 범위

이 문서는 [ADR 0036](0036-child-photo-access-and-retirement.md)의 "가족 소유자만 사진을 설정·교체·삭제할 수 있다"는 편집 권한 규칙만 좁은 범위로 대체한다.

다음 규칙은 ADR 0036과 [ADR 0037](0037-family-child-photo-local-cache.md)을 그대로 유지한다.

- 비공개 Storage 버킷과 server-only 접근, 256×256 원형 JPEG 재인코딩 및 메타데이터 제거
- 요청 시점의 현재 가족 구성원·아이 보관 상태 검증과 `generation` 기반 낙관적 동시성 제어(충돌 시 자동 재시도 금지)
- 퇴역 사진의 별도 정리 작업과 6회 자동 시도 상한
- 사진과 사진 경로를 기록 동기화, 백업·복원, AI, 알림에 포함하지 않는 원칙과 가족 사진 IndexedDB 캐시 격리 규칙
- 아이 보관(삭제) 자체의 `owner` 전용 권한 경계

## 결정

- 가족 모드에서는 `family_members.role`이 `owner` 또는 `parent`인 현재 가족 구성원 누구나 선택한 아이의 사진을 설정·교체·삭제할 수 있다.
- 다른 부모가 먼저 등록한 사진도 작성자 잠금 없이 `generation` 버전 확인을 거쳐 교체하거나 삭제할 수 있다.
- UI(`BebeStatApp`), DB 조회 함수(`bebestat_child_photo_view`), DB 편집 잠금 함수(`bebestat_child_photo_lock_editor`)는 모두 `owner`와 `parent`를 명시적으로 허용하며, 가족 구성원이 아닌 사용자나 보관된 아이에 대한 접근은 계속 차단한다.

## 이유

실제 가족 사용 환경에서는 두 부모(`owner`, `parent`)가 함께 아이 프로필 사진을 등록·교체·정리할 수 있어야 한다. 아이 기록 수정과 수유 간격 공유는 이미 두 부모 모두에게 열려 있으며, 사진 편집 역시 `generation` 충돌 검사와 비공개 저장소 격리가 이미 적용되어 있으므로 `owner` 단독 제한을 유지할 필요가 없다.
