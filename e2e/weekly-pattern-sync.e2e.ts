import { expect, test, type Page } from "@playwright/test";
import { version } from "../package.json";
import { EXTRA_STORAGE_WORKER_URL } from "../lib/extra-storage";
import { AUTOMATIC_SYNC_INTERVAL_MS } from "../lib/remote-sync";

async function waitForExtraRecordStorage(page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const worker = (await navigator.serviceWorker.getRegistration("/"))?.active;
    if (!worker) return false;
    return new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timeout = window.setTimeout(() => finish(false), 400);
      function finish(ready: boolean) {
        window.clearTimeout(timeout);
        channel.port1.close();
        resolve(ready);
      }
      channel.port1.onmessage = (event) => finish(event.data === true);
      worker.postMessage({ type: "CHECK_EXTRA_RECORD_STORAGE" }, [channel.port2]);
    });
  })).toBe(true);
}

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
    localStorage.setItem("bebestat-locale", "ko");
    localStorage.setItem("bebestat-auth", JSON.stringify({ access_token: token, refresh_token: "fixture", expires_at: expiresAt, user: fixtureUser }));
  }, { fixtureUser: user, token: `e30.${tokenPayload}.fixture`, expiresAt: now.getTime() / 1000 + 3600 });

  const appOrigin = baseURL && new URL(baseURL).origin;
  const requests: string[] = [];
  const supplementPresetRpc = "/rest/v1/rpc/sync_supplement_preset";
  const supplementRecordRpc = "/rest/v1/rpc/sync_extra_care_event";
  const solidFoodPresetRpc = "/rest/v1/rpc/sync_solid_food_preset";
  const solidFoodRecordRpc = "/rest/v1/rpc/sync_extra_care_event_v2";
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
      "/rest/v1/rpc/bebestat_server_time": new Date(now.getTime() + 120_000).toISOString(),
      [supplementPresetRpc]: null,
      [supplementRecordRpc]: { _syncOutcome: "APPLIED" },
      [solidFoodPresetRpc]: null,
      [solidFoodRecordRpc]: { _syncOutcome: "APPLIED" },
      "/rest/v1/babies": [{ id: babyId, family_id: familyId, display_name: "동기화 테스트 아이", birth_date: "2026-08-20",
        birth_timezone: "Asia/Tokyo", version: 1, created_at: created, updated_at: created }],
      "/rest/v1/rpc/pull_bebestat_records": { extras: [], legacy: [
        { id: "00000000-0000-4000-8000-000000000006", family_id: familyId, baby_id: babyId, event_type: "SLEEP",
          occurred_at: "2026-08-21T03:00:00.000Z", ended_at: "2026-08-21T04:00:00.000Z",
          version: 1, note: null, created_at: created, updated_at: "2026-08-21T04:00:00.000Z", deleted_at: null },
        { id: sleepId, family_id: familyId, baby_id: babyId, event_type: "SLEEP",
          occurred_at: "2026-08-27T14:20:00.000Z", ended_at: "2026-08-27T21:30:00.000Z",
          version: 1, note: null, created_at: "2026-08-27T14:20:00.000Z", updated_at: "2026-08-27T21:30:00.000Z", deleted_at: null },
        { id: napId, family_id: familyId, baby_id: babyId, event_type: "SLEEP",
          occurred_at: "2026-08-29T02:30:00.000Z", ended_at: "2026-08-29T03:01:00.000Z",
          version: 1, note: null, created_at: "2026-08-29T02:30:00.000Z", updated_at: "2026-08-29T03:01:00.000Z", deleted_at: null },
      ] },
    };
    const fixture = path === "/rest/v1/rpc/pull_bebestat_records_v2" ? "/rest/v1/rpc/pull_bebestat_records" : path;
    return route.fulfill(fixture in fixtures ? { headers, json: fixtures[fixture] } : { status: 404, headers });
  });

  const readSyncState = () => page.evaluate((scope) => new Promise<{ lastAttemptedAt: string; lastSuccessfulSyncAt: string; status: string }>((resolve, reject) => {
    const open = indexedDB.open("bebestat-local");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction("syncStates").objectStore("syncStates").get(scope);
      read.onsuccess = () => { db.close(); resolve(read.result); };
      read.onerror = () => { db.close(); reject(read.error); };
    };
  }), familyId);

  const waitForSyncToFinish = () => expect.poll(async () => {
    if ((await readSyncState())?.status !== "IDLE") return false;
    return page.evaluate(async (name) => {
      const { held = [], pending = [] } = await navigator.locks?.query() ?? {};
      return ![...held, ...pending].some((lock) => lock.name === name);
    }, `haruwa-sync:${familyId}`);
  }).toBe(true);

  const expectSyncRequests = async (...paths: string[]) => {
    await waitForSyncToFinish();
    // A write made during a sync can be sent by the next scheduled pass.
    await page.clock.fastForward(AUTOMATIC_SYNC_INTERVAL_MS);
    const received = () => requests.filter((request) => paths.includes(request)).sort();
    const expected = paths.sort();
    await expect.poll(received).toEqual(expected);
    await waitForSyncToFinish();
    expect(received()).toEqual(expected);
  };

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
  expect(requests).toContain("/rest/v1/rpc/pull_bebestat_records");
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
  await page.getByRole("button", { name: "이전 7일" }).click();
  await expect(page.locator(".pattern-column.selected")).toHaveAttribute("data-date", "2026-08-21");
  await expect(page.locator("#pattern-detail")).toContainText("수면 합계 1시간 0분");
  await page.getByRole("button", { name: "최근 7일로" }).click();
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
  await expect(footer.getByText(`BebeStat ${version}`, { exact: true })).toBeVisible();
  await expect(footer.getByText("가족 베타", { exact: true })).toBeVisible();
  await expect(footer.locator("p")).toHaveCount(0);

  await page.waitForFunction(async (url) => (await navigator.serviceWorker.getRegistration("/"))?.active?.scriptURL.endsWith(url), EXTRA_STORAGE_WORKER_URL);
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await page.locator(".quick-grid").getByRole("button", { name: "영양제", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "영양제", exact: true });
  await sheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "영양제 종류 관리", exact: true });
  await manager.getByLabel("새 영양제 이름").fill("가상 영양제");
  await manager.getByRole("button", { name: "추가", exact: true }).click();
  await expect(manager.getByRole("alert")).toContainText("앱 화면을 모두 닫았다가 다시");
  expect(requests).not.toContain(supplementPresetRpc);

  await previous.close();
  await waitForExtraRecordStorage(page);
  await manager.getByRole("button", { name: "추가", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "가상 영양제", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expectSyncRequests(supplementPresetRpc);
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(page.locator(".recent-section")).toContainText("가상 영양제");
  await expectSyncRequests(supplementRecordRpc);

  await page.locator(".quick-grid").getByRole("button", { name: "이유식・간식", exact: true }).click();
  const food = page.getByRole("dialog", { name: "이유식・간식", exact: true });
  await food.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  const foodManager = page.getByRole("dialog", { name: "이유식・간식 종류 관리", exact: true });
  await foodManager.getByLabel("새 이유식・간식 이름").fill("쌀미음");
  await foodManager.getByRole("button", { name: "추가", exact: true }).click();
  await expect(food.getByRole("button", { name: "쌀미음", exact: true })).toHaveAttribute("aria-pressed", "true");
  await food.getByLabel("메모", { exact: true }).fill("두 숟가락");
  await food.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(food).toBeHidden();
  await expect(page.locator(".recent-section")).toContainText("쌀미음");
  await expectSyncRequests(supplementPresetRpc, supplementRecordRpc, solidFoodPresetRpc, solidFoodRecordRpc);
});

test("shares an offline child interval edit with the other parent after reconnecting", async ({ page, browser, baseURL }) => {
  const familyId = "00000000-0000-4000-8000-000000000010";
  const ownerId = "00000000-0000-4000-8000-000000000011";
  const parentId = "00000000-0000-4000-8000-000000000012";
  const firstId = "00000000-0000-4000-8000-000000000013";
  const secondId = "00000000-0000-4000-8000-000000000014";
  const now = new Date("2026-12-07T01:00:00Z");
  const created = now.toISOString();
  const occurred = "2026-12-07T00:30:00Z";
  const babies = [{ id: firstId, name: "첫째" }, { id: secondId, name: "둘째" }];
  const members = [{ user_id: ownerId, role: "owner", family_id: familyId }, { user_id: parentId, role: "parent", family_id: familyId }];
  const saved = new Map([[secondId, { kind: "FORMULA", minutes: 300, edited_at: created, edit_id: "00000000-0000-4000-8000-000000000015" }]]);

  async function openAs(tab: typeof page, accountId: string) {
    const user = { id: accountId, email: `${accountId}@example.invalid`, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: created };
    const expiration = now.getTime() / 1000 + 3_600;
    const token = `e30.${Buffer.from(JSON.stringify({ sub: accountId, exp: expiration })).toString("base64url")}.fixture`;
    await tab.clock.install({ time: now });
    await tab.addInitScript(({ user, token, expiration }) => {
      localStorage.setItem("bebestat-locale", "ko");
      localStorage.setItem("bebestat-auth", JSON.stringify({ access_token: token, expires_at: expiration, refresh_token: "fixture", user }));
    }, { user, token, expiration });
    await tab.route("https://weekly-sync.invalid/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": request.headers()["access-control-request-headers"] ?? "authorization, apikey, content-type, x-client-info" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (url.pathname === "/rest/v1/rpc/set_baby_feeding_interval") {
        const { p_baby_id, p_kind, p_minutes, p_edited_at, p_edit_id } = request.postDataJSON();
        const row = { kind: p_kind, minutes: p_minutes, edited_at: p_edited_at, edit_id: p_edit_id };
        saved.set(p_baby_id, row);
        return route.fulfill({ headers, json: { outcome: "SAVED", interval: row } });
      }
      const fixtures: Record<string, unknown> = {
        "/auth/v1/user": user,
        "/rest/v1/family_members": url.searchParams.has("user_id") ? members.filter((member) => member.user_id === accountId) : members,
        "/rest/v1/rpc/bebestat_server_time": created,
        "/rest/v1/babies": babies.map(({ id, name }) => ({ id, family_id: familyId, display_name: name, birth_date: "2026-08-20",
          birth_timezone: "Asia/Tokyo", version: 1, created_at: created, updated_at: created,
          baby_feeding_intervals: saved.has(id) ? [saved.get(id)] : [] })),
        "/rest/v1/rpc/pull_bebestat_records": { extras: [], legacy: babies.map(({ id }, index) => ({
          id: `00000000-0000-4000-8000-00000000002${index}`, family_id: familyId, baby_id: id, event_type: "FEEDING",
          occurred_at: occurred, ended_at: null, version: 1, note: null, created_at: occurred, updated_at: occurred,
          feeding_details: [{ method: "BOTTLE", milk_type: "FORMULA", amount_known: false, offered_ml: null, consumed_ml: null }],
        })) },
      };
      const fixture = url.pathname === "/rest/v1/rpc/pull_bebestat_records_v2" ? "/rest/v1/rpc/pull_bebestat_records" : url.pathname;
      return route.fulfill(fixture in fixtures ? { headers, json: fixtures[fixture] } : { status: 404, headers });
    });
    await tab.goto("/");
    await expect(tab.locator(".next-feeding-estimate")).toBeVisible();
    await tab.waitForFunction(async (url) => (await navigator.serviceWorker.getRegistration("/"))?.active?.scriptURL.endsWith(url), EXTRA_STORAGE_WORKER_URL);
  }

  const secondDevice = await browser.newContext({ baseURL, locale: "ko-KR", timezoneId: "Asia/Tokyo", viewport: page.viewportSize() ?? undefined });
  try {
    const other = await secondDevice.newPage();
    await openAs(page, ownerId);

    await page.getByRole("button", { name: "더보기", exact: true }).click();
    await expect(page.getByText("같은 가족의 부모가 이 설정을 공유해요.", { exact: false })).toBeVisible();
    await page.context().setOffline(true);
    await waitForExtraRecordStorage(page);
    await page.getByRole("combobox", { name: "분유 시간", exact: true }).selectOption("4");
    await expect(page.getByRole("status").filter({ hasText: "이 기기에는 저장했어요." })).toBeVisible();
    expect(saved.has(firstId)).toBe(false);
    await page.getByRole("button", { name: "홈", exact: true }).click();
    await expect(page.locator(".next-feeding-estimate")).toContainText("마지막 분유 수유 후 4시간");
    await openAs(other, parentId);
    await expect(other.locator(".next-feeding-estimate")).toContainText("마지막 분유 수유 후 3시간");
    await page.bringToFront();
    await page.context().setOffline(false);
    await expect.poll(() => page.evaluate(() => navigator.onLine && document.visibilityState === "visible")).toBe(true);
    await expect.poll(async () => {
      if (!saved.has(firstId)) await page.clock.fastForward(AUTOMATIC_SYNC_INTERVAL_MS);
      return saved.get(firstId)?.minutes;
    }).toBe(240);

    await other.clock.fastForward(11_000);
    await other.getByRole("button", { name: "지금 동기화" }).click();
    const otherEstimate = other.locator(".next-feeding-estimate");
    await expect.poll(async () => {
      if (!(await otherEstimate.innerText()).includes("마지막 분유 수유 후 4시간")) {
        await other.clock.fastForward(AUTOMATIC_SYNC_INTERVAL_MS);
      }
      return otherEstimate.innerText();
    }).toContain("마지막 분유 수유 후 4시간");
    await other.getByRole("combobox", { name: "아이 선택" }).selectOption({ label: "둘째" });
    await expect(other.locator(".next-feeding-estimate")).toContainText("마지막 분유 수유 후 5시간");
    await other.getByRole("button", { name: "더보기", exact: true }).click();
    await expect(other.getByRole("combobox", { name: "설정할 아이" }).locator("option:checked")).toHaveText("둘째");
    await expect(other.getByRole("combobox", { name: "분유 시간", exact: true })).toHaveValue("5");
  } finally {
    await secondDevice.close();
  }
});
