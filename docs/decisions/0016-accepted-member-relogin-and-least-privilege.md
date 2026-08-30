# ADR 0016 — 수락된 가족 구성원 재로그인과 detail table 최소 권한

> 상태: 채택
> 날짜: 2026-08-30

## 배경

부모 초대코드는 한 번만 사용한다. 기존 OTP 발급 route가 매 로그인마다 활성 초대를 요구하면 이미 가족에 합류한 부모가 로그아웃 후 다시 로그인할 수 없다. 또한 v0.2 detail table 일부는 RLS가 있더라도 기본 table grant가 필요 이상으로 넓었다.

## 결정

1. owner 허용목록에 없더라도 `auth.users`와 `family_members`에 이미 연결된 이메일은 활성 초대 없이 OTP를 다시 요청할 수 있다.
2. 이메일 구성원 조회 함수는 `service_role`만 실행할 수 있고 browser의 `anon`·`authenticated`에는 노출하지 않는다.
3. 첫 합류는 계속 지정 이메일, 미수락·미폐기·미만료 초대를 요구한다.
4. 측정·특이사항·수정이력 table의 browser 직접 권한은 `SELECT`만 허용하고 쓰기는 기존 bounded security-definer RPC로만 수행한다.
5. 함수 실행 권한과 table grant는 pgTAP 회귀 검사와 CI에서 검증한다.

## 결과

- 일회용 초대를 다시 살리지 않고도 기존 부모가 같은 이메일로 재로그인할 수 있다.
- browser token이 탈취되더라도 detail/history table에 직접 DDL·write를 수행할 수 있는 범위를 줄인다.
- server route는 service role을 사용하므로 비밀키 관리와 request 상한을 계속 지켜야 한다.
