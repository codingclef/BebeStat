-- Projects created with automatic Data API grants disabled do not implicitly
-- grant table privileges to service_role. RLS bypass alone is not sufficient:
-- PostgreSQL object privileges are still required for server-only operations.
--
-- Keep anon/authenticated grants intentionally narrow in the earlier core
-- migration. Only the server-only service_role receives full API access here.

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public
  grant all privileges on tables to service_role;

alter default privileges in schema public
  grant all privileges on sequences to service_role;

alter default privileges in schema public
  grant execute on functions to service_role;
