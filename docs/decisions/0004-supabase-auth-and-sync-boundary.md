# ADR 0004: Supabase는 가족 원격 원본이고 IndexedDB는 UI의 로컬 원본이다

- 상태: Superseded in part by ADR 0005 and ADR 0006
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
6. 앱 시작, session 복구, online 복귀, visible 복귀, 로컬 write 직후, 사용자의 `지금 동기화`에서 push 후 incremental pull한다. foreground polling 추가 결정은 ADR 0006을 따른다.
7. 로그아웃 전에 pending mutation이 없어야 하며, 로그아웃 시 현재 가족 scope의 로컬 건강정보를 제거한다.
8. Supabase 환경 변수가 없는 빌드는 기존 local-only 모드로 동작한다. 브라우저에는 URL과 publishable key만 제공한다. `service_role`은 서버 Route Handler에서 허용된 beta user의 최초 Auth 계정 생성에만 사용하고 client component, browser bundle, 응답·로그에는 절대 포함하지 않는다.
9. version conflict는 재시도 대기열에서 즉시 제거하고 `localConflicts.localPayload`에 격리한다. 같은 entity의 미해결 conflict가 있으면 이후 변경도 원격 RPC를 호출하지 않고 해당 conflict에 병합한다. 일시적인 네트워크·서버 오류만 대기열에 남긴다.
10. 동일 브라우저의 탭과 설치형 PWA가 동시에 동기화하지 않도록 family scope별 Web Lock을 사용한다. IndexedDB mutation의 성공 삭제와 실패 갱신은 현재 row가 여전히 존재하는지 transaction 안에서 확인하여, 다른 context가 삭제한 mutation을 오래된 snapshot으로 되살리지 않는다.
11. RPC의 version mismatch는 PostgreSQL serialization failure인 `40001`을 사용하지 않고 application exception `P0001 / SYNC_CONFLICT`로 반환한다. 새 client는 이를 conflict로 격리하고, 구 client는 일반 실패로 중단되어 한 번의 sync에서 conflict 호출을 계속 진행하지 않는다.
12. 자동 sync 실패는 IndexedDB에 연속 실패 횟수와 다음 허용 시각을 기록하고 30초, 2분, 5분, 15분, 30분의 상한 있는 지수 backoff를 적용한다. 앱 재실행·다른 탭도 이 제한을 공유한다.
13. 한 sync pass는 entity group 25개까지만 push한다. 같은 origin의 중복 탭은 Web Lock을 기다렸다가 재실행하지 않고, 이미 실행 중이면 해당 trigger를 생략한다.
14. 수동 sync도 최근 요청 후 10초 동안 다시 실행하지 않는다. Supabase SDK의 520·503 GET 자동 재시도는 끄고 모든 PostgREST 요청을 10초 안에 중단한다. `sync_baby`, `sync_care_event`에는 각각 5초 statement timeout과 2초 lock timeout을 적용한다.

## 결과

- 기록 성공 여부는 계속 로컬 transaction으로 결정되며 네트워크 실패는 `동기화 대기`가 된다.
- 서로 무관한 가족은 RLS로 분리되고, 같은 event의 동시 수정은 local conflict로 보존된다.
- 영구 conflict는 자동 재전송되지 않으며 동일 브라우저의 중복 실행과 stale mutation 부활이 차단된다.
- IndexedDB schema v2는 sync state와 conflict를 추가하며 기존 아기 row의 version을 forward migration으로 채운다.
- 원격 Supabase project, custom SMTP, migration 배포가 완료되기 전에는 배포 앱이 local-only 모드를 유지한다.
- 가족 beta 허용목록은 Auth 계정 생성 경계일 뿐 family membership 초대를 대체하지 않는다. 두 번째 부모를 같은 가족에 연결하는 기능은 `family_invites` 흐름으로 구현한다.
