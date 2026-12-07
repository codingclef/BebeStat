import { expect, test } from "@playwright/test";
import { version } from "../package.json";

test("keeps weekly pattern interactions read-only with family sync enabled", async ({ page, baseURL }) => {
  const familyId = "00000000-0000-4000-8000-000000000001";
  const userId = "00000000-0000-4000-8000-000000000002";
  const babyId = "00000000-0000-4000-8000-000000000003";
  const sleepId = "00000000-0000-4000-8000-000000000004";
  const napId = "00000000-0000-4000-8000-000000000005";
  const now = new Date("2026-08-29T03:00:00Z");
  const created = "2026-08-20T03:00:00.000Z";
  const user = { id: userId, email: "weekly@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: created };
  const tokenPayload = Buffer.from(JSON.stringify({ sub: userId, exp: now.getTime() / 1000 + 3600 })).toString("base64url");
  await page.clock.install({ time: now });
  await page.addInitScript(({ fixtureUser, token, expiresAt }) => {
    localStorage.setItem("haruwa-locale", "ko");
    localStorage.setItem("haruwa-auth", JSON.stringify({ access_token: token, refresh_token: "fixture", expires_at: expiresAt, user: fixtureUser }));
  }, { fixtureUser: user, token: `e30.${tokenPayload}.fixture`, expiresAt: now.getTime() / 1000 + 3600 });

  const appOrigin = baseURL && new URL(baseURL).origin;
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === appOrigin && url.pathname.startsWith("/api/")) requests.push(url.pathname);
  });
  await page.route("https://weekly-sync.invalid/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": request.headers()["access-control-request-headers"] ?? "authorization, apikey, content-type, x-client-info" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    requests.push(path);
    const fixtures: Record<string, unknown> = {
      "/auth/v1/user": user,
      "/rest/v1/family_members": [{ family_id: familyId, user_id: userId, role: "owner" }],
      "/rest/v1/rpc/haruwa_server_time": new Date(now.getTime() + 120_000).toISOString(),
      "/rest/v1/rpc/sync_supplement_preset": null,
      "/rest/v1/rpc/sync_extra_care_event": { _syncOutcome: "APPLIED" },
      "/rest/v1/rpc/sync_solid_food_preset": null,
      "/rest/v1/rpc/sync_extra_care_event_v2": { _syncOutcome: "APPLIED" },
      "/rest/v1/babies": [{ id: babyId, family_id: familyId, display_name: "동기화 테스트 아이", birth_date: "2026-08-20",
        birth_timezone: "Asia/Tokyo", version: 1, created_at: created, updated_at: created }],
      "/rest/v1/rpc/pull_haruwa_records": { extras: [], legacy: [
        { id: sleepId, family_id: familyId, baby_id: babyId, event_type: "SLEEP",
          occurred_at: "2026-08-27T14:20:00.000Z", ended_at: "2026-08-27T21:30:00.000Z",
          version: 1, note: null, created_at: "2026-08-27T14:20:00.000Z", updated_at: "2026-08-27T21:30:00.000Z", deleted_at: null },
        { id: napId, family_id: familyId, baby_id: babyId, event_type: "SLEEP",
          occurred_at: "2026-08-29T02:30:00.000Z", ended_at: "2026-08-29T03:01:00.000Z",
          version: 1, note: null, created_at: "2026-08-29T02:30:00.000Z", updated_at: "2026-08-29T03:01:00.000Z", deleted_at: null },
      ] },
    };
    const fixture = path === "/rest/v1/rpc/pull_haruwa_records_v2" ? "/rest/v1/rpc/pull_haruwa_records" : path;
    return route.fulfill(fixture in fixtures ? { headers, json: fixtures[fixture] } : { status: 404, headers });
  });

  const readSyncState = () => page.evaluate((scope) => new Promise<{ lastAttemptedAt: string; lastSuccessfulSyncAt: string }>((resolve, reject) => {
    const open = indexedDB.open("haruwa-local");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction("syncStates").objectStore("syncStates").get(scope);
      read.onsuccess = () => { db.close(); resolve(read.result); };
      read.onerror = () => { db.close(); reject(read.error); };
    };
  }), familyId);

  // Open one app page before a worker is active, as can happen on a first
  // install or upgrade when a previous page is still open.
  const previous = await page.context().newPage();
  await previous.addInitScript(() => {
    Object.defineProperty(navigator.serviceWorker, "register", {
      value: () => Promise.reject(new Error("Previous worker fixture")),
    });
  });
  await previous.goto("/rescue");
  expect(await previous.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(false);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "지금 동기화" })).toHaveText("동기화됨");
  await expect.poll(async () => (await readSyncState())?.lastSuccessfulSyncAt).toBeTruthy();
  expect(requests).toContain("/rest/v1/rpc/pull_haruwa_records");
  const baseline = await readSyncState();
  const requestCount = requests.length;

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  await expect(page.locator("#pattern-detail")).toContainText("수면 합계 31분");
  await page.getByRole("combobox", { name: "날짜 변경" }).selectOption("2026-08-28");
  await expect(page.locator(".pattern-column.selected")).toHaveAttribute("data-date", "2026-08-28");
  await expect(page.locator("#pattern-detail")).toContainText("수면 합계 7시간 10분");
  await page.locator("#pattern-detail summary").getByText("수면", { exact: true }).click();
  await expect(page.getByText("8/27 23:20 ~ 8/28 06:30", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "7일 평균 상세보기", exact: true }).click();
  const average = page.getByRole("dialog", { name: "7일 평균", exact: true });
  await expect(average.getByText("7시간 10분", { exact: true }).first()).toBeVisible();
  await average.getByRole("button", { name: "닫기", exact: true }).click();
  const futureOverlay = page.locator(".pattern-track .pattern-future");
  const initialCutoff = await futureOverlay.getAttribute("style");
  await page.clock.runFor(1500);
  await expect.poll(() => futureOverlay.getAttribute("style")).not.toBe(initialCutoff);
  await page.getByRole("button", { name: "오늘", exact: true }).click();
  expect(requests).toHaveLength(requestCount);
  expect(await readSyncState()).toEqual(baseline);

  await page.getByRole("button", { name: "더보기", exact: true }).click();
  const settings = page.locator(".settings-screen");
  await expect(settings).toBeVisible();
  await expect(settings.getByText(/AI에게 묻기|병원에 보여주기/)).toHaveCount(0);
  await expect(settings.locator('a[href="/ai-preview"]')).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "병원 모드 열기", exact: true })).toHaveCount(0);
  const footer = settings.locator(".version-footer");
  await expect(footer.getByText(`HARUWA ${version}`, { exact: true })).toBeVisible();
  await expect(footer.getByText("가족 베타", { exact: true })).toBeVisible();
  await expect(footer.locator("p")).toHaveCount(0);

  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration("/"))?.active?.scriptURL.endsWith("/sw.js?records=9"));
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await page.locator(".quick-grid").getByRole("button", { name: "영양제", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "영양제", exact: true });
  await sheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "영양제 종류 관리", exact: true });
  await manager.getByLabel("새 영양제 이름").fill("가상 영양제");
  await manager.getByRole("button", { name: "추가", exact: true }).click();
  await expect(manager.getByRole("alert")).toContainText("앱 화면을 모두 닫았다가 다시");
  expect(requests).not.toContain("/rest/v1/rpc/sync_supplement_preset");

  await previous.close();
  await manager.getByRole("button", { name: "추가", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "가상 영양제", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => requests.filter((request) => request === "/rest/v1/rpc/sync_supplement_preset").length).toBe(1);
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(page.locator(".recent-section")).toContainText("가상 영양제");
  await expect.poll(() => requests.filter((request) => request === "/rest/v1/rpc/sync_extra_care_event").length).toBe(1);

  await page.locator(".quick-grid").getByRole("button", { name: "이유식・간식", exact: true }).click();
  const food = page.getByRole("dialog", { name: "이유식・간식", exact: true });
  await food.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  const foodManager = page.getByRole("dialog", { name: "이유식・간식 종류 관리", exact: true });
  await foodManager.getByLabel("새 이유식・간식 이름").fill("쌀미음");
  await foodManager.getByRole("button", { name: "추가", exact: true }).click();
  await expect(food.getByRole("button", { name: "쌀미음", exact: true })).toHaveAttribute("aria-pressed", "true");
  await food.getByLabel("메모", { exact: true }).fill("두 숟가락");
  await food.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect.poll(() => requests.filter((request) => request === "/rest/v1/rpc/sync_extra_care_event_v2").length).toBe(1);
  await expect.poll(() => requests.filter((request) => request === "/rest/v1/rpc/sync_solid_food_preset").length).toBe(1);

});
