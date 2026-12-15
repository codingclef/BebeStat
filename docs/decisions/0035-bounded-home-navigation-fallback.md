# ADR 0035 — 느린 연결에서 홈 캐시를 여는 기준

- 상태: 채택
- 결정일: 2026-12-13
- 적용 버전: v0.3.35

Android 홈 화면에서 앱을 열 때 첫 페이지 응답이 지연되면 웹 화면이 그려지기 전까지 시작 아이콘이 표시된다. Chromium에서 네트워크 응답이 늦고 홈 캐시는 준비된 조건을 재현했다.

- [ADR 0010](0010-passive-service-worker-updates.md)의 네트워크 우선 정책에 쿼리 없는 홈(`/`)의 대기 기준을 추가한다. 2초 동안 응답이 없으면 홈 HTML과 필요한 파일이 모두 준비된 캐시를 연다. 준비된 캐시가 없으면 시작한 네트워크 요청을 기다린다. 네트워크 요청이 먼저 실패하면 기존 fallback을 사용한다.
- 대기 중 열 수 있는 캐시의 홈 HTML은 `X-BebeStat-Home-Shell: 1`로 [ADR 0034](0034-retire-legacy-device-support.md)의 BebeStat 기기 저장소를 지원한다고 표시해야 한다. 이 조건을 확인한 뒤 그 HTML이 참조하는 `/_next/static/` asset이 모두 같은 캐시에 있는지 확인한다.
- 새 worker를 설치할 때는 참조 asset을 먼저 저장한 뒤 홈 HTML을 교체한다. 설치 준비 중인 HTML이나 다운로드가 끊긴 HTML은 기존 캐시를 덮어쓰지 않는다.
- 새 worker의 수동 대기 lifecycle과 기록 데이터 저장 규칙은 ADR 0010과 ADR 0034를 따른다.
