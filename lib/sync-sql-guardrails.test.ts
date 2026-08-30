import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("v0.2 database overload guardrails", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/20260829010000_v02_event_details.sql"), "utf8");
  const latestSql = readFileSync(join(process.cwd(), "supabase/migrations/20260830030000_measurement_sync_guards.sql"), "utf8");

  it("delegates to the bounded LWW core exactly once and never calls itself", () => {
    const body = sql.slice(sql.indexOf("create or replace function public.sync_care_event_v2"));
    expect(body.match(/result := public\.sync_care_event\(/g)).toHaveLength(1);
    expect(body).not.toContain("result := public.sync_care_event_v2(");
  });

  it("keeps hard statement and lock timeouts on the public wrapper", () => {
    expect(latestSql).toContain("set statement_timeout = '5s'");
    expect(latestSql).toContain("set lock_timeout = '2s'");
  });

  it("keeps the latest wrapper non-recursive and deletion-safe", () => {
    const body = latestSql.slice(latestSql.indexOf("create or replace function public.sync_care_event_v2"));
    expect(body.match(/result := public\.sync_care_event\(/g)).toHaveLength(1);
    expect(body).not.toContain("result := public.sync_care_event_v2(");
    expect(body).toContain("if event_payload ->> 'deletedAt' is not null then");
  });
});
