# ADR 0004: Supabase는 가족 원격 원본이고 IndexedDB는 UI의 로컬 원본이다

- 상태: Accepted
- 날짜: 2026-08-26
- 관련 범위: Phase 2 auth, remote sync, PWA

## 배경

HARUWA는 네트워크가 불안정한 새벽에도 기록 tap이 즉시 완료돼야 하지만, 두 부모가 서로 다른 기기에서 같은 가족 기록을 공유하고 기기 분실에도 복구할 수 있어야 한다. 브라우저가 원격 table을 UI 원본으로 직접 읽으면 offline 기록과 timer 복구가 네트워크 상태에 종속된다.

## 결정

1. UI는 계속 Dexie/IndexedDB만 읽고, Supabase PostgreSQL은 가족 공유와 복구를 위한 원격 원본으로 사용한다.
2. 로그인은 이메일 6자리 OTP와 Supabase의 지속 session을 사용한다. 가족 beta에서는 공개 signup을 끄고, 서버 전용 허용목록과 `service_role`을 가진 Route Handler만 최초 Auth user를 생성한다. 이후 OTP 발송은 `shouldCreateUser: false`로 제한한다.
3. 최초 로그인 사용자는 owner 1명인 가족을 원자적으로 생성하고, 로그인 전 로컬 기록은 그 가족 scope로 한 번만 이전한다.
4. 모든 public health table에 RLS를 켜고 익명 권한을 회수한다. 인증 사용자의 일반 write도 회수하고, 가족 membership과 version을 확인하는 `sync_baby`, `sync_care_event` RPC만 write 경계로 사용한다.
5. care event와 detail/segment 갱신은 한 DB transaction에서 처리한다. client UUID와 version compare-and-swap으로 retry는 idempotent하게 처리하고 version 충돌은 자동 덮어쓰지 않는다.
6. 앱 시작, session 복구, online 복귀, visible 복귀, 로컬 write 직후, 사용자의 `지금 동기화`에서 push 후 incremental pull한다. v0.1에는 polling과 Realtime을 넣지 않는다.
7. 로그아웃 전에 pending mutation이 없어야 하며, 로그아웃 시 현재 가족 scope의 로컬 건강정보를 제거한다.
8. Supabase 환경 변수가 없는 빌드는 기존 local-only 모드로 동작한다. 브라우저에는 URL과 publishable key만 제공한다. `service_role`은 서버 Route Handler에서 허용된 beta user의 최초 Auth 계정 생성에만 사용하고 client component, browser bundle, 응답·로그에는 절대 포함하지 않는다.

## 결과

- 기록 성공 여부는 계속 로컬 transaction으로 결정되며 네트워크 실패는 `동기화 대기`가 된다.
- 서로 무관한 가족은 RLS로 분리되고, 같은 event의 동시 수정은 local conflict로 보존된다.
- IndexedDB schema v2는 sync state와 conflict를 추가하며 기존 아기 row의 version을 forward migration으로 채운다.
- 원격 Supabase project, custom SMTP, migration 배포가 완료되기 전에는 배포 앱이 local-only 모드를 유지한다.
- 가족 beta 허용목록은 Auth 계정 생성 경계일 뿐 family membership 초대를 대체하지 않는다. 두 번째 부모를 같은 가족에 연결하는 기능은 `family_invites` 흐름으로 구현한다.
