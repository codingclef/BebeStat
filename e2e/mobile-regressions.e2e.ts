import { expect, test, type Locator, type Page } from "@playwright/test";
import { version } from "../package.json";

async function configureDevice(page: Page, locale: "ko" | "ja" = "ko", theme: "light" | "dark" = "light") {
  await page.addInitScript(({ localeValue, themeValue }) => {
    window.localStorage.setItem("bebestat-locale", localeValue);
    window.localStorage.setItem("bebestat-theme", themeValue);
  }, { localeValue: locale, themeValue: theme });
}

async function onboard(page: Page, locale: "ko" | "ja" = "ko", birthDate = "2020-01-01") {
  await page.goto("/");
  const nameLabel = locale === "ko" ? "표시 이름" : "表示名";
  const birthLabel = locale === "ko" ? "출생일 · 필수" : "生年月日・必須";
  const startLabel = locale === "ko" ? "기록 시작하기" : "記録を始める";
  await page.getByLabel(nameLabel).fill(locale === "ko" ? "테스트 아이" : "テスト赤ちゃん");
  await page.getByLabel(birthLabel).fill(birthDate);
  await page.getByRole("button", { name: startLabel, exact: true }).click();
  await expect(page.locator(".screen-home")).toBeVisible();
}

test("uses the same BebeStat records on a new device and in a second tab", async ({ page, context }) => {
  await configureDevice(page);
  await onboard(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".screen-home")).toContainText("테스트 아이");
  await page.reload();
  await expect(page.locator(".screen-home")).toContainText("테스트 아이");
  const names = await page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name));
  expect(names).toContain("bebestat-local");
  expect(names).not.toContain("haruwa-local");
});

function tokyoDateTimeInputValue(timestamp: number) {
  return new Date(timestamp + 9 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

function tokyoDateInputValue(timestamp = Date.now()) {
  return tokyoDateTimeInputValue(timestamp).slice(0, 10);
}

function tokyoEstimateTime(timestamp: number, today: number) {
  const clock = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tokyo" }).format(new Date(timestamp));
  return tokyoDateTimeInputValue(timestamp).slice(0, 10) === tokyoDateTimeInputValue(today).slice(0, 10) ? clock : `내일 ${clock}`;
}

async function assertNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
}

async function assertDateFieldsFit(page: Page) {
  const fields = page.locator(".datetime-input-frame");
  await expect(fields.first()).toBeVisible();
  const count = await fields.count();
  for (let index = 0; index < count; index += 1) {
    const box = await fields.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 0.5);
    expect(Math.round(box!.height)).toBeGreaterThanOrEqual(44);
  }
}

async function corruptOnlyMeasurement(page: Page, value: number) {
  await page.evaluate(({ nextValue, databaseName }) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction("measurementDetails", "readwrite");
      const store = transaction.objectStore("measurementDetails");
      const rows = store.getAll();
      rows.onerror = () => reject(rows.error);
      rows.onsuccess = () => {
        const [measurement] = rows.result;
        if (!measurement) {
          reject(new Error("Measurement fixture was not created"));
          return;
        }
        store.put({ ...measurement, value: nextValue });
      };
      transaction.onerror = () => reject(transaction.error);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
    };
  }), { nextValue: value, databaseName: "bebestat-local" });
  await page.reload();
}

test("serves restrictive browser security headers", async ({ page }) => {
  const response = await page.goto("/");
  expect(response).not.toBeNull();
  const headers = response!.headers();
  expect(headers["x-bebestat-home-shell"]).toBe("1");
  expect((await page.request.get("/rescue")).headers()["x-bebestat-home-shell"]).toBeUndefined();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toContain("object-src 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["permissions-policy"]).toContain("geolocation=(self)");
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["content-security-policy"]).toContain("https://api.open-meteo.com https://geocoding-api.open-meteo.com https://photon.komoot.io");
});

test("serves BebeStat browser and home-screen branding", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("BebeStat");
  await expect(page.locator('meta[name="application-name"]')).toHaveAttribute("content", "BebeStat");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "BebeStat");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/bebestat-icon-32.png");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/bebestat-apple-touch-icon.png");

  const response = await page.request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({
    name: "BebeStat",
    short_name: "BebeStat",
    start_url: "/",
    display: "standalone",
    icons: [
      { src: "/bebestat-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/bebestat-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/bebestat-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  });
});

test("changes home outfit temperature independently and recommends illustrated outdoor accessories", async ({ page }) => {
  const now = new Date("2026-12-05T10:00:00+09:00");
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 320, height: 680 });
  await configureDevice(page);
  await page.addInitScript(() => {
    // Keep mock API requests in the page so Playwright can route them in WebKit.
    Object.defineProperty(navigator.serviceWorker, "register", {
      value: () => Promise.reject(new Error("Service worker disabled for the weather fixture")),
    });
    Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
      value: (_success: PositionCallback, failure: PositionErrorCallback) => failure({ code: 1 } as GeolocationPositionError),
    });
  });
  let forecasts = 0;
  let reverseRequests = 0;
  await page.route("https://photon.komoot.io/**", (route) => { reverseRequests++; return route.abort(); });
  await page.route("https://api.open-meteo.com/v1/forecast?*", (route) => {
    forecasts++;
    expect(new URL(route.request().url()).searchParams.get("latitude")).toBe("35.44");
    return route.fulfill({ json: { current: { temperature_2m: 6, time: +now / 1000, weather_code: 61 } } });
  });
  await page.route("https://geocoding-api.open-meteo.com/v1/search?*", (route) => route.fulfill({
    json: { results: [
      { id: 1, name: "요코하마", admin1: "아오모리", latitude: 41.1, longitude: 141.2 },
      { id: 2, name: "요코하마", admin1: "가나가와", latitude: 35.4431, longitude: 139.638 },
    ] },
  }));

  await onboard(page, "ko", "2026-07-05");
  const outfit = page.getByRole("region", { name: "오늘 뭐 입힐까요?" });
  await expect(outfit.getByText("22°C")).toBeVisible();
  await outfit.getByRole("button", { name: "실내 온도 1도 높이기" }).click();
  await expect(outfit.getByText("23°C")).toBeVisible();
  await outfit.getByRole("tab", { name: "잠잘 때" }).click();
  await expect(outfit.getByText("21°C")).toBeVisible();
  await outfit.getByRole("button", { name: "침실 온도 1도 낮추기" }).click();
  await expect(outfit.getByText("20°C")).toBeVisible();
  await page.reload();
  await expect(outfit.getByText("23°C")).toBeVisible();
  await outfit.getByRole("tab", { name: "잠잘 때" }).click();
  await expect(outfit.getByText("20°C")).toBeVisible();
  await outfit.getByRole("tab", { name: "외출" }).click();
  expect(forecasts).toBe(0);
  await outfit.getByRole("button", { name: "현재 위치로 날씨 보기" }).click();
  await expect(outfit.getByRole("status")).toContainText("현재 위치를 확인할 수 없어요");
  await expect(outfit.getByRole("button", { name: "현재 위치로 날씨 보기" })).toBeEnabled();
  await outfit.getByRole("button", { name: "지역 선택" }).click();
  await outfit.getByRole("searchbox").fill("요코하마");
  await outfit.getByRole("button", { name: "검색", exact: true }).click();
  await outfit.getByRole("button", { name: "요코하마 · 가나가와" }).click();
  await expect(outfit.getByText("6°C · 비")).toBeVisible();
  await expect(outfit.getByRole("button", { name: "지역 변경" })).toBeFocused();
  await expect(outfit.getByText("레그워머", { exact: true })).toBeVisible();
  await expect(outfit.getByText("유모차 레인커버", { exact: true })).toBeVisible();
  expect(forecasts).toBe(1);
  await assertNoHorizontalOverflow(page);
  await page.clock.setFixedTime(new Date(+now + 30 * 60_000));
  await expect(outfit.getByRole("status")).toContainText("예보 시간이 지났어요");
  await expect(outfit.getByText("6°C · 비")).toHaveCount(0);
  expect(forecasts).toBe(1);
  expect(reverseRequests).toBe(0);
});

test("shows the authorized current region and keeps the forecast if region lookup fails", async ({ page }) => {
  const now = new Date("2026-12-05T10:00:00+09:00");
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 320, height: 680 });
  await configureDevice(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.serviceWorker, "register", { value: () => Promise.reject(new Error("Use page routes for the weather fixture")) });
    let fixes = 0;
    Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
      value: (success: PositionCallback) => {
        fixes++;
        success({ coords: { latitude: fixes === 1 ? 35.65547 : 37.56512, longitude: 139.69721 }, timestamp: Date.now() } as GeolocationPosition);
      },
    });
  });
  let reverse = 0;
  await page.route("https://photon.komoot.io/reverse?*", (route) => {
    reverse++;
    expect(new URL(route.request().url()).searchParams.get("lat")).toBe(reverse === 1 ? "35.66" : "37.57");
    return reverse === 1
      ? route.fulfill({ json: { features: [{ properties: { type: "district", name: "渋谷区", city: "東京都" } }] } })
      : route.fulfill({ status: 503 });
  });
  await page.route("https://api.open-meteo.com/v1/forecast?*", (route) => route.fulfill({
    json: { current: { temperature_2m: 6, time: (+now + (new URL(route.request().url()).searchParams.get("latitude") === "37.57" ? 30 * 60_000 : 0)) / 1000, weather_code: 0 } },
  }));

  await onboard(page, "ko", "2026-07-05");
  const outfit = page.getByRole("region", { name: "오늘 뭐 입힐까요?" });
  await outfit.getByRole("tab", { name: "외출" }).click();
  expect(reverse).toBe(0);
  await expect(outfit.getByText(/Open-Meteo와 Photon/)).toBeVisible();
  await outfit.getByRole("button", { name: "현재 위치로 날씨 보기" }).click();
  await expect(outfit.getByText("東京都 渋谷区 · 현재 예보")).toBeVisible();
  await expect(outfit.getByRole("link", { name: "© OpenStreetMap" })).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.clock.setFixedTime(new Date(+now + 30 * 60_000));
  await expect(outfit.getByText(/Open-Meteo와 Photon/)).toBeVisible();
  await outfit.getByRole("button", { name: "예보 새로고침" }).click();
  await expect(outfit.getByText("현재 위치 · 현재 예보")).toBeVisible();
  await expect(outfit.getByText("6°C · 맑음")).toBeVisible();
  expect(reverse).toBe(2);
});

test("keeps outfit feedback quiet and changes a recommendation only after consent", async ({ page }) => {
  const now = Date.parse("2026-12-05T10:00:00+09:00");
  const dayMs = 86_400_000;
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 320, height: 740 });
  await configureDevice(page);
  await onboard(page, "ko", "2026-07-05");
  const outfit = page.getByRole("region", { name: "오늘 뭐 입힐까요?" });
  const review = outfit.getByRole("group", { name: "후기 남기기" });
  const cold = review.getByRole("button", { name: "추워 보였어요" });
  const proposal = outfit.getByRole("button", { name: "추천을 조정해 볼까요?" });
  const short = outfit.getByText("반소매 보디수트", { exact: true });
  const long = outfit.getByText("긴소매 보디수트", { exact: true });
  await cold.click(); // The example temperature is not evidence for a change.
  await outfit.getByRole("button", { name: "실내 온도 1도 높이기" }).click();
  await outfit.getByRole("button", { name: "실내 온도 1도 낮추기" }).click();
  for (let day = 1; day <= 2; day++) {
    await page.clock.setFixedTime(now + day * dayMs);
    await cold.click();
  }
  await expect(proposal).toHaveCount(0);
  await page.clock.setFixedTime(now + 3 * dayMs);
  await cold.click();
  await expect(cold).toHaveAttribute("aria-pressed", "true");
  await expect(short).toBeVisible();
  await expect(page.getByText(/다음부터 입는 옷을/)).toHaveCount(0);
  await proposal.click();
  const sheet = page.getByRole("dialog", { name: "실내 추천 조정" });
  await expect(sheet.getByText(/다음부터 입는 옷을/)).toBeVisible();
  // The shared sheet focuses its first control on the next animation frame before it can handle Escape.
  await expect(sheet.locator(".entry-close")).toBeFocused();
  await assertNoHorizontalOverflow(page);
  await page.keyboard.press("Escape");
  await expect(proposal).toBeFocused();
  await expect(short).toBeVisible();
  await proposal.click();
  await sheet.getByRole("button", { name: "기본 추천 유지" }).click();
  await expect(proposal).toHaveCount(0);
  await expect(short).toBeVisible();
  for (let day = 3; day <= 5; day++) {
    await page.clock.setFixedTime(now + day * dayMs);
    await cold.click();
  }
  await proposal.click();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("bebestat-outfit-feedback-v1:"));
    if (!key) throw new Error("Missing outfit feedback fixture");
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  });
  await sheet.getByRole("button", { name: "추천에 반영" }).click();
  await expect(outfit.getByRole("alert")).toContainText("현재 조건이 달라졌어요");
  await expect(outfit.getByRole("tabpanel", { name: "집에서" })).toBeFocused();
  await expect(short).toBeVisible();
  for (let day = 5; day <= 7; day++) {
    await page.clock.setFixedTime(now + day * dayMs);
    await cold.click();
  }
  await proposal.click();
  await sheet.getByRole("button", { name: "추천에 반영" }).click();
  await expect(long).toBeVisible();
  await expect(outfit.getByRole("tabpanel", { name: "집에서" })).toBeFocused();
  await expect(outfit.getByText(/추천 적용 중|따뜻하게 추천/)).toHaveCount(0);
  await page.reload();
  await expect(long).toBeVisible();
  await outfit.getByRole("button", { name: "실내 온도 1도 높이기" }).click();
  await outfit.getByRole("button", { name: "실내 온도 1도 높이기" }).click();
  await expect(short).toBeVisible();
  await outfit.getByRole("button", { name: "실내 온도 1도 낮추기" }).click();
  await outfit.getByRole("button", { name: "실내 온도 1도 낮추기" }).click();
  await expect(long).toBeVisible();
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  const settings = page.getByRole("region", { name: "복장 추천 설정" });
  await expect(settings.getByText("집에서 · 따뜻하게 추천")).toBeVisible();
  await settings.getByRole("button", { name: "기본 추천으로 되돌리기" }).click();
  await expect(settings.getByText("기본 추천을 사용 중이에요.")).toBeVisible();
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(short).toBeVisible();
  await expect(proposal).toHaveCount(0);
});

test("groups expressed breast milk under the breast milk estimate", async ({ page }) => {
  await configureDevice(page);
  await onboard(page, "ko", tokyoDateInputValue());
  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await page.getByRole("button", { name: "유축 모유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  await expect(page.locator(".next-feeding-estimate")).toContainText("마지막 모유 수유 후 2시간 30분");
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("combobox", { name: "모유·유축 모유 분", exact: true }).selectOption("40");
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(page.locator(".next-feeding-estimate")).toContainText("마지막 모유 수유 후 2시간 40분");
});

test("shows the default next feeding estimate and hides it during active breastfeeding", async ({ page }) => {
  const now = new Date("2026-12-04T00:32:00+09:00");
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(now);
  await configureDevice(page, "ko", "dark");
  await onboard(page, "ko", tokyoDateInputValue(now.getTime()));
  await expect(page.locator(".next-feeding-estimate")).toHaveCount(0);

  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await page.getByRole("button", { name: "분유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  const estimate = page.locator(".next-feeding-estimate");
  const estimateTime = estimate.locator("strong");
  await expect(estimate).toBeVisible();
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간");
  await expect(estimateTime).toHaveText("03:32");

  const fiveHoursAgo = now.getTime() - 5 * 60 * 60_000;
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.locator(".record-summary").first().click();
  await page.getByRole("button", { name: "기록 수정", exact: true }).click();
  await page.getByLabel("발생 시각", { exact: true }).fill(tokyoDateTimeInputValue(fiveHoursAgo));
  await page.getByRole("button", { name: "수정 내용 저장", exact: true }).click();
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(estimate).toContainText("예상 시간이 지났어요");
  await expect(estimateTime).toHaveText("어제 22:32");
  await expect(estimateTime).toHaveCSS("font-size", "22px");
  const [titleBox, timeBox, estimateBox] = await Promise.all([estimate.getByText("다음 수유 예상").boundingBox(), estimateTime.boundingBox(), estimate.boundingBox()]);
  expect(Math.abs(timeBox!.y - titleBox!.y)).toBeLessThan(titleBox!.height);
  expect(timeBox!.x).toBeGreaterThan(titleBox!.x + titleBox!.width);
  expect(estimateBox!.x + estimateBox!.width - (timeBox!.x + timeBox!.width)).toBeCloseTo(16, 0);
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "모유 수유 시작", exact: true }).click();
  await page.getByRole("button", { name: "왼쪽 왼쪽부터", exact: true }).click();
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await expect(page.locator(".next-feeding-estimate")).toHaveCount(0);
  await assertNoHorizontalOverflow(page);
});

test("shows the selected child's last wake and hides elapsed time across a recording gap", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(new Date("2026-12-03T22:30:00+09:00"));
  await configureDevice(page, "ko", "dark");
  await onboard(page);

  const wake = page.locator(".last-wake-summary");
  const wakeTime = wake.locator("time");
  const startSleep = page.getByRole("button", { name: "수면 시작", exact: true });
  const sleepBanner = page.locator(".active-sleep-banner");
  const home = page.getByRole("button", { name: "홈", exact: true });
  const analysis = page.getByRole("button", { name: "분석", exact: true });

  await expect(wake).toHaveCount(0);
  await startSleep.click();
  await page.clock.setFixedTime(new Date("2026-12-03T23:50:00+09:00"));
  await sleepBanner.click();
  await expect(wakeTime).toHaveText("23:50");
  await expect(wake).toContainText("방금 깼어요");
  await expect(page.locator(".next-feeding-estimate")).toHaveCount(0);

  await page.clock.setFixedTime(new Date("2026-12-04T01:32:00+09:00"));
  await expect(wakeTime).toHaveText("어제 23:50");
  await expect(wake).toContainText("깬 지 1시간 42분");
  await assertNoHorizontalOverflow(page);

  await analysis.click();
  await page.getByRole("button", { name: "최근 24시간", exact: true }).click();
  await page.getByRole("button", { name: "지난 24시간 기록 누락 표시하기", exact: true }).click();
  await expect(page.getByRole("button", { name: "기록 누락 표시 취소", exact: true })).toBeVisible();
  await home.click();
  await expect(wakeTime).toHaveText("어제 23:50");
  await expect(wake.locator("span")).toHaveCount(0);

  await startSleep.click();
  await expect(sleepBanner).toBeVisible();
  await expect(wake).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2026-12-04T01:47:00+09:00"));
  await sleepBanner.click();
  await expect(wakeTime).toHaveText("01:47");
  await expect(wake).toContainText("방금 깼어요");

  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "아이 추가", exact: true }).click();
  const newChild = page.getByRole("dialog", { name: "아이 추가" });
  await newChild.getByLabel("표시 이름").fill("둘째");
  await newChild.getByLabel("출생일 · 필수").fill("2022-01-01");
  await newChild.getByRole("button", { name: "아이 추가하기" }).click();
  await home.click();
  const child = page.getByRole("combobox", { name: "아이 선택", exact: true });
  await child.selectOption({ label: "둘째" });
  await expect(wake).toHaveCount(0);
  await child.selectOption({ label: "테스트 아이" });
  await expect(wakeTime).toHaveText("01:47");

  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "밝게", exact: true }).click();
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await page.clock.setFixedTime(new Date("2026-12-04T03:29:00+09:00"));
  await expect(page.getByRole("region", { name: "最後の起床", exact: true })).toContainText("起きてから1時間42分");
  await assertNoHorizontalOverflow(page);

  await page.clock.setFixedTime(new Date("2026-12-05T01:48:00+09:00"));
  await expect(wakeTime).toHaveText("昨日 01:47");
  await expect(wake.locator("span")).toHaveCount(0);
});

test("changes the formula estimate for an existing feeding and keeps the interval after reopening", async ({ page }) => {
  const recordedAt = new Date();
  await page.clock.setFixedTime(recordedAt);
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await page.getByRole("button", { name: "분유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  const estimate = page.locator(".next-feeding-estimate");
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간");

  const more = page.getByRole("button", { name: "더보기", exact: true });
  const formula = page.getByRole("combobox", { name: "분유 분", exact: true });
  await more.click();
  await expect(formula).toHaveValue("0");
  await formula.selectOption("20");
  await expect(page.getByRole("combobox", { name: "모유·유축 모유 시간", exact: true })).toHaveValue("2");
  await expect(page.getByRole("combobox", { name: "모유·유축 모유 분", exact: true })).toHaveValue("30");
  expect((await formula.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(estimate.locator("strong")).toHaveText(tokyoEstimateTime(recordedAt.getTime() + 200 * 60_000, recordedAt.getTime()));
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간 20분");
  await page.reload();
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간 20분");

  await more.click();
  await page.getByRole("button", { name: "어둡게", exact: true }).click();
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  const japaneseFormula = page.getByRole("combobox", { name: "ミルクの分", exact: true });
  await expect(japaneseFormula).toHaveValue("20");
  await expect(japaneseFormula.locator("option:checked")).toHaveText("20分");
  await assertNoHorizontalOverflow(page);
  const japaneseHome = page.getByRole("button", { name: "ホーム", exact: true });
  await japaneseHome.click();
  await expect(estimate).toContainText("最後のミルクから3時間20分");
  await page.getByRole("navigation", { name: "メインメニュー" }).getByRole("button", { name: "その他", exact: true }).click();
  await japaneseFormula.selectOption({ label: "00分" });
  await japaneseHome.click();
  await expect(estimate).toContainText("最後のミルクから3時間");
});

test("limits eight-hour intervals to zero minutes and makes minutes editable below the limit", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T18:10:00+09:00"));
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await page.getByRole("button", { name: "분유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  const more = page.getByRole("button", { name: "더보기", exact: true });
  await more.click();
  const group = page.getByRole("group", { name: "분유", exact: true });
  const hours = group.getByRole("combobox", { name: "분유 시간", exact: true });
  const minutes = group.getByRole("combobox", { name: "분유 분", exact: true });
  await expect(hours.locator("option")).toHaveText(["1시간", "2시간", "3시간", "4시간", "5시간", "6시간", "7시간", "8시간"]);
  await expect(minutes.locator("option")).toHaveText(["00분", "10분", "20분", "30분", "40분", "50분"]);
  await hours.selectOption("7");
  await minutes.selectOption("40");
  await hours.selectOption("8");
  await expect(minutes).toBeDisabled();
  await expect(minutes.locator("option:checked")).toHaveText("00분");
  await expect(group).toContainText("최대 8시간까지 설정할 수 있어요.");
  await expect(page.getByRole("combobox", { name: "모유·유축 모유 분", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(page.locator(".next-feeding-estimate strong")).toHaveText("내일 02:10");
  await assertNoHorizontalOverflow(page);
  await more.click();
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  await expect(page.locator(".next-feeding-estimate strong")).toHaveText("明日 02:10");

  await page.reload();
  await more.click();
  await expect(hours).toHaveValue("8");
  await expect(minutes).toBeDisabled();
  await hours.selectOption("7");
  await expect(minutes).toBeEnabled();
  await expect(minutes).toHaveValue("0");
  await expect(group.getByText("최대 8시간까지 설정할 수 있어요.")).toHaveCount(0);
});

test("imports old intervals explicitly and preserves them until a complete new choice is saved", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);
  await page.evaluate(() => {
    window.localStorage.setItem("bebestat-next-feeding-breast-minutes-v2", "45");
    window.localStorage.setItem("bebestat-next-feeding-formula-minutes-v2", "165");
  });
  const readSaved = () => page.evaluate(() => [
    window.localStorage.getItem("bebestat-next-feeding-breast-minutes-v2"),
    window.localStorage.getItem("bebestat-next-feeding-formula-minutes-v2"),
  ]);
  await page.reload();
  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await page.getByRole("button", { name: "분유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  const estimate = page.locator(".next-feeding-estimate");
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간");
  const more = page.getByRole("button", { name: "더보기", exact: true });
  await more.click();
  const breast = page.getByRole("group", { name: "모유·유축 모유", exact: true });
  const breastHours = breast.getByRole("combobox", { name: "모유·유축 모유 시간", exact: true });
  const breastMinutes = breast.getByRole("combobox", { name: "모유·유축 모유 분", exact: true });
  const formulaMinutes = page.getByRole("combobox", { name: "분유 분", exact: true });
  await expect(page.getByText("이 기기의 이전 간격은 모유·유축 모유 45분, 분유 2시간 45분이에요.")).toBeVisible();
  await page.getByRole("button", { name: "이 아이에게 이전 간격 적용" }).click();
  await expect(breast).toContainText("현재 적용 중인 간격은 45분이에요.");
  await expect(breastHours.locator("option:checked")).toHaveText("0시간");
  await expect(breastMinutes.locator("option:checked")).toBeDisabled();
  await expect(formulaMinutes.locator("option:checked")).toHaveText("45분");
  expect(await readSaved()).toEqual(["45", "165"]);

  await breastHours.selectOption("1");
  await expect(breastHours).toHaveValue("1");
  await expect(breast).toContainText("현재 적용 중인 간격은 45분이에요.");
  expect(await readSaved()).toEqual(["45", "165"]);
  await page.reload();
  await expect(estimate).toContainText("마지막 분유 수유 후 2시간 45분");
  await more.click();
  await expect(breastHours).toHaveValue("0");

  await breastMinutes.selectOption("40");
  expect(await readSaved()).toEqual(["45", "165"]);
  await breastHours.selectOption("1");
  await expect(breastMinutes).toHaveValue("40");
  await expect(breast.getByText("현재 적용 중인 간격은 45분이에요.")).toHaveCount(0);
  await formulaMinutes.selectOption("50");
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(estimate).toContainText("마지막 분유 수유 후 2시간 50분");
  expect(await readSaved()).toEqual(["45", "165"]);
});

test("keeps the last saved feeding interval if writing one setting fails", async ({ page }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "feedingIntervals" && value.kind === "FORMULA" && window.sessionStorage.getItem("fail-formula-write")) {
        throw new DOMException("Simulated storage failure", "QuotaExceededError");
      }
      return key === undefined ? put.call(this, value) : put.call(this, value, key);
    };
  });
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await page.getByRole("button", { name: "분유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();

  const more = page.getByRole("button", { name: "더보기", exact: true });
  const formula = page.getByRole("combobox", { name: "분유 분", exact: true });
  const alert = page.getByRole("region", { name: "다음 수유 예상 간격" }).getByRole("alert");
  await more.click();
  await page.evaluate(() => window.sessionStorage.setItem("fail-formula-write", "yes"));
  await formula.selectOption("20");
  await expect(formula).toHaveValue("0");
  await expect(alert).toContainText("간격을 저장하지 못했어요");
  await page.getByRole("combobox", { name: "모유·유축 모유 분", exact: true }).selectOption("40");
  await expect(alert).toBeVisible();

  await page.getByRole("button", { name: "홈", exact: true }).click();
  const estimate = page.locator(".next-feeding-estimate");
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간");
  await more.click();
  await page.evaluate(() => window.sessionStorage.removeItem("fail-formula-write"));
  await formula.selectOption("20");
  await expect(alert).toHaveCount(0);
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(estimate).toContainText("마지막 분유 수유 후 3시간 20분");
});

test("shares independently saved feeding intervals within the same browser storage", async ({ page, context, browser }) => {
  await configureDevice(page);
  await onboard(page);
  const other = await context.newPage();
  await other.goto("/");
  for (const tab of [page, other]) await tab.getByRole("button", { name: "더보기", exact: true }).click();
  const breast = (tab: Page) => tab.getByRole("combobox", { name: "모유·유축 모유 분", exact: true });
  const formula = (tab: Page) => tab.getByRole("combobox", { name: "분유 분", exact: true });
  await Promise.all([breast(page).selectOption("40"), formula(other).selectOption("20")]);
  for (const tab of [page, other]) {
    await expect(breast(tab)).toHaveValue("40");
    await expect(formula(tab)).toHaveValue("20");
  }

  const isolated = await browser.newPage();
  try {
    await configureDevice(isolated);
    await onboard(isolated);
    await isolated.getByRole("button", { name: "더보기", exact: true }).click();
    await expect(breast(isolated)).toHaveValue("30");
    await expect(formula(isolated)).toHaveValue("0");
  } finally {
    await isolated.close();
  }
  await other.evaluate(() => window.localStorage.clear());
  await expect(breast(page)).toHaveValue("40");
  await expect(formula(page)).toHaveValue("20");
});

test("merges simultaneous hour and minute changes to the same feeding interval", async ({ page, context }) => {
  await configureDevice(page);
  await onboard(page);
  const other = await context.newPage();
  await other.goto("/");
  for (const tab of [page, other]) await tab.getByRole("button", { name: "더보기", exact: true }).click();

  const hours = page.getByRole("combobox", { name: "분유 시간", exact: true });
  const minutes = other.getByRole("combobox", { name: "분유 분", exact: true });
  await expect(hours).toHaveValue("3");
  await expect(minutes).toHaveValue("0");
  await Promise.all([hours.selectOption("4"), minutes.selectOption("20")]);
  await expect(hours).toHaveValue("4");
  await expect(minutes).toHaveValue("20");
  await page.reload();
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await expect(hours).toHaveValue("4");
  await expect(page.getByRole("combobox", { name: "분유 분", exact: true })).toHaveValue("20");
});

test("drops an incomplete legacy feeding interval draft when another tab changes that interval", async ({ page, context }) => {
  await configureDevice(page);
  await onboard(page);
  await page.evaluate(() => window.localStorage.setItem("bebestat-next-feeding-formula-minutes-v2", "165"));
  const other = await context.newPage();
  await other.goto("/");
  for (const tab of [page, other]) await tab.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "이 아이에게 이전 간격 적용" }).click();
  const hours = page.getByRole("combobox", { name: "분유 시간", exact: true });
  const minutes = page.getByRole("combobox", { name: "분유 분", exact: true });
  const otherMinutes = other.getByRole("combobox", { name: "분유 분", exact: true });
  await expect(minutes).toHaveValue("45");
  await expect(otherMinutes).toHaveValue("45");
  await hours.selectOption("3");
  await expect(hours).toHaveValue("3");
  await otherMinutes.selectOption("30");
  await expect(minutes).toHaveValue("30");
  await expect(hours).toHaveValue("2");
  await minutes.selectOption("20");
  await expect(otherMinutes).toHaveValue("20");
  await expect(hours).toHaveValue("2");
});

test("shows the selected child's interval on home and keeps each child's settings independent", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);
  const more = page.getByRole("button", { name: "더보기", exact: true });
  const home = page.getByRole("button", { name: "홈", exact: true });
  const setChild = page.getByRole("combobox", { name: "설정할 아이" });
  const homeChild = page.getByRole("combobox", { name: "아이 선택" });
  const formulaHours = page.getByRole("combobox", { name: "분유 시간", exact: true });
  const estimate = page.locator(".next-feeding-estimate");
  async function recordFormula() {
    await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
    await page.getByRole("button", { name: "분유", exact: true }).click();
    await page.locator(".amount-chips button").first().click();
    await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  }

  await recordFormula();
  await more.click();
  await formulaHours.selectOption("4");
  await expect(formulaHours).toHaveValue("4");
  await page.getByRole("button", { name: "아이 추가", exact: true }).click();
  const newChild = page.getByRole("dialog", { name: "아이 추가" });
  await newChild.getByLabel("표시 이름").fill("둘째");
  await newChild.getByLabel("출생일 · 필수").fill("2022-01-01");
  await newChild.getByRole("button", { name: "아이 추가하기" }).click();
  await expect(setChild.getByRole("option")).toHaveCount(2);
  await setChild.selectOption({ label: "둘째" });
  await expect(formulaHours).toHaveValue("3");
  await formulaHours.selectOption("5");
  await expect(formulaHours).toHaveValue("5");
  await home.click();
  await homeChild.selectOption({ label: "둘째" });
  await recordFormula();
  await expect(estimate).toContainText("마지막 분유 수유 후 5시간");
  await homeChild.selectOption({ label: "테스트 아이" });
  await expect(estimate).toContainText("마지막 분유 수유 후 4시간");
  await more.click();
  await expect(setChild.locator("option:checked")).toHaveText("테스트 아이");
  await expect(formulaHours).toHaveValue("4");
  await setChild.selectOption({ label: "둘째" });
  await expect(formulaHours).toHaveValue("5");
});

test("returns to an active breast timer after reopening unless the parent chose home", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "모유 수유 시작", exact: true }).click();
  await page.getByRole("button", { name: "왼쪽 왼쪽부터", exact: true }).click();
  await expect(page.locator(".timer-screen")).toBeVisible();

  await page.reload();
  await expect(page.locator(".timer-screen")).toBeVisible();
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();
  await expect(page.locator(".active-timer-banner")).toBeVisible();

  await page.locator(".active-timer-banner").click();
  await page.reload();
  await expect(page.locator(".timer-screen")).toBeVisible();
  await page.getByRole("button", { name: "수유 끝내기", exact: true }).click();
  await expect(page.locator(".screen-home")).toBeVisible();
  await expect(page.locator(".active-timer-banner")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();
  await expect(page.locator(".active-timer-banner")).toHaveCount(0);
});

test("automatically finishes at 30 minutes across both sides while excluding pauses", async ({ page }) => {
  const startedAt = Date.parse("2026-10-28T01:00:00.000Z");
  await page.clock.setFixedTime(startedAt);
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "모유 수유 시작", exact: true }).click();
  await page.getByRole("button", { name: "왼쪽 왼쪽부터", exact: true }).click();
  await expect(page.locator(".timer-note")).toContainText("합계 30분이 되면 자동으로 종료");

  await page.clock.setFixedTime(startedAt + 10 * 60_000);
  await page.locator(".side-switch button").nth(1).click();
  await expect(page.locator(".side-switch button").nth(1)).toHaveClass("active");
  await page.clock.setFixedTime(startedAt + 20 * 60_000);
  await page.getByRole("button", { name: "일시정지", exact: true }).click();
  await expect(page.locator(".timer-state")).toContainText("잠시 멈춤");
  await page.clock.setFixedTime(startedAt + 80 * 60_000);
  await expect(page.locator(".timer-clock small")).toHaveText("전체 20:00");
  await page.getByRole("button", { name: "계속하기", exact: true }).click();
  await expect(page.locator(".timer-state")).toContainText("오른쪽 수유");
  await page.clock.setFixedTime(startedAt + 90 * 60_000 - 1000);
  await expect(page.locator(".timer-clock small")).toHaveText("전체 29:59");
  await page.getByRole("button", { name: "뒤로", exact: true }).click();
  await expect(page.locator(".active-timer-banner")).toBeVisible();

  await page.clock.setFixedTime(startedAt + 90 * 60_000);
  await expect(page.locator(".active-timer-banner")).toHaveCount(0);
  await expect(page.getByText("수유 시간이 30분이 되어 자동으로 종료하고 기록했어요.", { exact: true })).toBeVisible();
  await expect(page.locator(".record-breast")).toContainText("왼쪽 10분 · 오른쪽 20분");
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();
  await expect(page.locator(".active-timer-banner")).toHaveCount(0);
  await expect(page.locator(".record-breast")).toContainText("왼쪽 10분 · 오른쪽 20분");
});

test("caps an overdue breast timer at 30 minutes when the app reopens", async ({ page }) => {
  const startedAt = Date.parse("2026-10-28T01:00:00.000Z");
  await page.clock.setFixedTime(startedAt);
  await configureDevice(page, "ja", "dark");
  await onboard(page, "ja");
  await page.getByRole("button", { name: "母乳", exact: true }).click();
  await page.getByRole("button", { name: "左 左から", exact: true }).click();
  await expect(page.locator(".timer-note")).toContainText("合計30分になると、自動で終了");
  await page.goto("about:blank");
  await page.clock.setFixedTime(startedAt + 45 * 60_000);
  await page.goto("/");

  await expect(page.locator(".screen-home")).toBeVisible();
  await expect(page.locator(".active-timer-banner")).toHaveCount(0);
  await expect(page.locator(".record-breast")).toContainText("左 30分 · 右 0分");
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();
  await expect(page.locator(".record-breast")).toContainText("左 30分 · 右 0分");
});

test("scrolls long screens inside the desktop app frame", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await configureDevice(page);
  await onboard(page, "ko", tokyoDateInputValue());
  const screen = page.locator(".screen-home");
  const before = await screen.evaluate((element) => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop }));

  expect(before.scrollHeight).toBeGreaterThan(before.clientHeight);
  await screen.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  expect(await screen.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test("keeps the internal AI preview isolated from record and AI APIs", async ({ page }, testInfo) => {
  const japanese = testInfo.project.name.includes("flip");
  await configureDevice(page, japanese ? "ja" : "ko", japanese ? "dark" : "light");
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/ai") || request.url().includes("supabase.co")) apiRequests.push(request.url());
  });

  await page.goto("/ai-preview");
  await expect(page.getByRole("heading", { name: japanese ? "AIに聞く" : "AI에게 묻기", exact: true })).toBeVisible();
  const introFits = await page.getByTestId("ai-preview-intro").evaluate((element) => element.scrollWidth <= element.clientWidth);
  expect(introFits).toBe(true);
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: japanese ? /赤ちゃん1に合わせて回答/ : /아이 1에게 맞춰 답변/ }).click();
  await expect(page.getByRole("heading", { name: japanese ? "AIデータ利用のご案内" : "AI 데이터 사용 안내", exact: true })).toBeVisible();
  await page.getByLabel(japanese ? "上記を確認し、AI機能の利用に同意します。" : "위 내용을 확인했고 AI 기능 사용에 동의해요.").check();
  await page.getByRole("button", { name: japanese ? "同意して続ける" : "동의하고 계속", exact: true }).click();
  await expect(page.getByText(japanese ? "赤ちゃん1に合わせて回答中" : "아이 1에게 맞춰 답변 중", { exact: true })).toBeVisible();

  await page.getByPlaceholder(japanese ? "質問を入力してください" : "질문을 입력해주세요").fill(japanese ? "排便がつらそうなとき、どう手伝えばいい？" : "배변을 힘들어 보일 때 어떻게 도울 수 있을까?");
  await page.getByRole("button", { name: japanese ? "送信" : "보내기", exact: true }).click();
  await expect(page.getByText(japanese ? /実際のAIや赤ちゃんの記録には接続していません/ : /실제 AI와 아이 기록에는 연결하지 않았어요/)).toBeVisible();
  const messagesFit = await page.getByTestId("ai-message").evaluateAll((elements) => elements.every((element) => element.scrollWidth <= element.clientWidth));
  expect(messagesFit).toBe(true);
  await page.getByRole("button", { name: japanese ? "使用した記録と限界" : "사용한 기록과 한계", exact: true }).click();
  await expect(page.getByText(japanese ? /実際の赤ちゃんの記録、自由メモ、家族情報は読み取りも送信もしていません/ : /실제 아이 기록, 자유 메모, 가족 정보는 읽거나 전송하지 않았어요/)).toBeVisible();
  await page.getByRole("button", { name: japanese ? "自分の会話" : "내 대화", exact: true }).click();
  await expect(page.getByRole("heading", { name: japanese ? "自分の会話" : "내 대화", exact: true })).toBeVisible();
  await expect(page.getByText(japanese ? /保管済み|進行中/ : /보관됨|진행 중/)).toHaveCount(0);
  const openButton = page.getByRole("button", { name: japanese ? /赤ちゃん1の記録について 開く/ : /아이 1 기록 질문 열기/ });
  await expect(page.getByRole("button", { name: japanese ? "開く" : "열기", exact: true })).toHaveCount(0);
  const deleteButton = page.getByRole("button", { name: japanese ? "削除" : "삭제", exact: true });
  const [openBox, deleteBox] = await Promise.all([openButton.boundingBox(), deleteButton.boundingBox()]);
  expect(openBox).not.toBeNull();
  expect(deleteBox).not.toBeNull();
  const deleteCenter = deleteBox!.y + deleteBox!.height / 2;
  expect(deleteCenter).toBeGreaterThan(openBox!.y);
  expect(deleteCenter).toBeLessThan(openBox!.y + openBox!.height);
  await openButton.click();
  await expect(page.getByRole("heading", { name: japanese ? "赤ちゃん1の記録について" : "아이 1 기록 질문", exact: true })).toBeVisible();
  await page.getByRole("button", { name: japanese ? "自分の会話" : "내 대화", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: japanese ? "自分の会話をすべて削除" : "내 대화 전체 삭제", exact: true }).click();
  await expect(page.getByText(japanese ? "保存された会話はまだありません。" : "아직 저장된 대화가 없어요.", { exact: true })).toBeVisible();
  await assertNoHorizontalOverflow(page);
  expect(apiRequests).toEqual([]);
});

test("prepares the installed app shell and records locally while offline", async ({ page, context, browserName }) => {
  await configureDevice(page);
  await onboard(page, "ko", tokyoDateInputValue());
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("Service worker is unavailable");
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();
  const cachedPaths = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const shellCacheName = cacheNames.find((name) => name.startsWith("bebestat-app-shell-"));
    if (!shellCacheName) return [];
    return (await (await caches.open(shellCacheName)).keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cachedPaths).toContain("/");
  expect(cachedPaths.some((path) => path.startsWith("/_next/static/"))).toBe(true);
  expect(cachedPaths.some((path) => path.startsWith("/_next/static/media/bebestat-icon-192."))).toBe(true);
  expect(cachedPaths).toEqual(expect.arrayContaining([
    "/bebestat-apple-touch-icon.png", "/bebestat-icon-32.png", "/bebestat-icon-192.png", "/bebestat-icon-512.png",
    "/bebestat-icon-maskable.png", "/bebestat-notification-badge.png",
    "/outfits/clothes-v1.webp", "/outfits/layers-v1.webp", "/outfits/extras-v1.webp", "/outfits/socks-hats-v1.webp", "/outfits/winter-v1.webp",
    "/outfits/terry-sleeper-v2.webp", "/outfits/fleece-sleeper-v2.webp", "/outfits/thick-cover-v2.webp", "/outfits/padded-v2.webp",
    "/outfits/towel-blanket-v2.webp", "/outfits/cape-v2.webp", "/outfits/mittens-v2.webp", "/outfits/umbrella-v2.webp",
    "/outfits/light-quilt-v2.webp", "/outfits/gloves-v2.webp", "/outfits/two-way-v2.webp", "/outfits/thick-two-way-v2.webp", "/outfits/snowsuit-v2.webp",
  ]));

  // Playwright WebKit currently throws an engine-level error when a controlled
  // service-worker page is reloaded after context.setOffline(). Its cache
  // inventory is still verified above; physical iPhone offline reopen remains
  // on the release checklist. Chromium exercises the complete offline flow.
  if (browserName === "webkit") return;

  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".screen-home")).toBeVisible();
  const outfit = page.getByRole("region", { name: "오늘 뭐 입힐까요?" });
  await expect(outfit.getByText("짧은 배냇저고리")).toBeVisible();
  await outfit.getByRole("tab", { name: "잠잘 때" }).click();
  await expect(outfit.getByText("여섯 겹 거즈 수면조끼")).toBeVisible();
  await page.getByRole("button", { name: "소변", exact: true }).click();
  await expect(page.getByText("기기에 저장됨", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await expect(page.locator(".settings-screen .title-header img")).toHaveJSProperty("naturalWidth", 192);
  await page.getByRole("combobox", { name: "분유 분", exact: true }).selectOption("20");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "분유 분", exact: true })).toHaveValue("20");
  await context.setOffline(false);
});

test("updates document language, permits zoom, and contains modal focus", async ({ page }) => {
  await configureDevice(page, "ja", "dark");
  await onboard(page, "ja");

  await expect(page.locator("html")).toHaveAttribute("lang", "ja-JP");
  const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewport ?? "").not.toMatch(/maximum-scale|user-scalable/);

  const openButton = page.getByRole("button", { name: "記録", exact: true });
  await openButton.focus();
  await openButton.click();
  const dialog = page.locator('.entry-sheet[role="dialog"]');
  await expect(dialog).toBeVisible();
  await expect(page.locator(".app-frame > .screen")).toHaveAttribute("inert", "");
  await expect(page.locator(".app-frame > .screen")).toHaveAttribute("aria-hidden", "true");
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.entry-sheet[role="dialog"]')))).toBe(true);
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.entry-sheet[role="dialog"]')))).toBe(true);
  await page.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(openButton).toBeFocused();
});

test("locks the existing viewport only in the installed mobile app", async ({ page, browserName }) => {
  await page.addInitScript((ios) => {
    if (ios) {
      Object.defineProperty(navigator, "standalone", { value: true });
    } else {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query) => query === "(display-mode: standalone) and (pointer: coarse)"
        ? matchMedia("all")
        : matchMedia(query);
    }
  }, browserName === "webkit");
  await configureDevice(page);
  await onboard(page);
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();

  const viewport = page.locator('meta[name="viewport"]');
  await expect(viewport).toHaveCount(1);
  await expect(viewport).toHaveAttribute("content", [
    "width=device-width", "initial-scale=1", "viewport-fit=cover",
    "minimum-scale=1", "maximum-scale=1", "user-scalable=no",
  ].join(", "));
});

test("groups records by the actual local calendar date", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "소변", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.locator(".record-diaper .record-summary").first().click();
  await page.getByRole("button", { name: "기록 수정", exact: true }).click();

  const yesterday = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    const part = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T12:00`;
  });
  await page.getByLabel("발생 시각").fill(yesterday);
  await page.getByRole("button", { name: "수정 내용 저장", exact: true }).click();

  await page.getByRole("button", { name: "홈", exact: true }).click();
  await page.getByRole("button", { name: "대변", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();

  await expect(page.locator(".timeline-date-group .date-label")).toHaveText(["오늘", "어제"]);
});

test("opens the native date-time picker from a record edit", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "소변", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.locator(".record-diaper .record-summary").first().click();
  await page.getByRole("button", { name: "기록 수정", exact: true }).click();

  const field = page.getByLabel("발생 시각", { exact: true });
  await field.evaluate((input: HTMLInputElement) => {
    input.showPicker = () => { input.dataset.pickerOpened = "true"; };
  });
  await field.click();

  await expect(field).toHaveAttribute("data-picker-opened", "true");
});

test("keeps record sheets isolated and saves a past measurement minute", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "다른 기록", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-entry-sheet-open", "true");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).position)).toBe("fixed");
  await expect.poll(() => page.locator(".app-frame > .screen").evaluate((screen) => getComputedStyle(screen).overflow)).toBe("hidden");

  const weightInput = page.locator(".other-record-sheet input[type=number]");
  await expect(weightInput).toBeVisible();
  expect(await weightInput.evaluate((input) => document.activeElement === input)).toBe(false);
  await assertDateFieldsFit(page);

  const future = await page.evaluate(() => {
    const date = new Date(Date.now() + 10 * 60_000);
    const part = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
  });
  await page.getByLabel("발생 시각").fill(future);
  await weightInput.fill("3520");
  await page.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(page.getByText("현재보다 5분 넘게 미래인 시각은 저장할 수 없어요.", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-entry-sheet-open", "true");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).position)).not.toBe("fixed");

  await page.getByRole("button", { name: "다른 기록", exact: true }).click();
  const yesterday = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    const part = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T13:24`;
  });
  await page.getByLabel("발생 시각").fill(yesterday);
  await weightInput.fill("3520");
  await page.getByRole("button", { name: "기록하기", exact: true }).click();

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.getByRole("button", { name: "측정", exact: true }).click();
  await expect(page.locator(".timeline-date-group .date-label")).toHaveText(["어제"]);
  await expect(page.locator(".record-measurement")).toContainText("3520g");
  await expect(page.locator(".record-measurement time")).toHaveText("13:24");
  await assertNoHorizontalOverflow(page);
});

test("identifies an invalid record, explains its saved value, and clears it after repair", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "다른 기록", exact: true }).click();
  await page.locator(".other-record-sheet input[type=number]").fill("3000");
  await page.getByRole("button", { name: "기록하기", exact: true }).click();
  await corruptOnlyMeasurement(page, 30_230_000);

  await expect(page.getByRole("button", { name: "확인 필요한 기록 보기", exact: true })).toContainText("확인 필요 1건");
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  const reviewEntry = page.locator(".data-review-entry-setting");
  await expect(reviewEntry).toContainText("확인 필요한 기록 1건");
  await expect(reviewEntry).toContainText("어떤 기록과 값이 문제인지");
  await reviewEntry.getByRole("button", { name: "문제 기록 확인하기", exact: true }).click();

  await expect(page.getByRole("heading", { name: "확인 필요한 기록", exact: true })).toBeVisible();
  await expect(page.locator(".data-issue-item")).toContainText("측정값이 입력 범위를 벗어났어요");
  await expect(page.locator(".data-issue-value")).toContainText("30,230,000g");
  await expect(page.locator(".data-issue-meta")).toContainText("테스트 아이");
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "수정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "측정 기록 수정", exact: true })).toBeVisible();
  await page.getByLabel("체중").fill("3200");
  await page.getByRole("button", { name: "수정 내용 저장", exact: true }).click();
  await expect(page.getByText("현재 값 문제는 모두 정리됐어요", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "설정으로 돌아가기", exact: true }).click();
  await expect(page.locator(".data-review-entry-setting")).toHaveCount(0);
  await assertNoHorizontalOverflow(page);
});

test("filters every shipped timeline record category without horizontal overflow", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await expect(page.getByRole("button", { name: "분유", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "유축 모유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  await page.getByRole("button", { name: "소변", exact: true }).click();
  await page.getByRole("button", { name: "수면 시작", exact: true }).click();
  await page.locator(".active-sleep-banner").click();

  await page.getByRole("button", { name: "다른 기록", exact: true }).click();
  await page.locator(".other-record-sheet input[type=number]").fill("3600");
  await page.getByRole("button", { name: "기록하기", exact: true }).click();
  await page.getByRole("button", { name: "다른 기록", exact: true }).click();
  await page.getByRole("button", { name: "특이사항", exact: true }).click();
  await page.getByRole("button", { name: "기록하기", exact: true }).click();

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const filters = page.locator(".filter-row button");
  await expect(filters).toHaveCount(8);
  expect(await page.locator(".filter-row").evaluate((row) => getComputedStyle(row).gridTemplateColumns.split(" ").length)).toBe(4);

  for (const [label, selector] of [
    ["수유", ".record-bottle"],
    ["기저귀", ".record-diaper"],
    ["수면", ".record-sleep"],
    ["측정", ".record-measurement"],
    ["특이사항", ".record-observation"],
  ] as const) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page.locator(".timeline-date-group .record-row")).toHaveCount(1);
    await expect(page.locator(selector)).toBeVisible();
  }

  await page.getByRole("button", { name: "전체", exact: true }).click();
  await expect(page.locator(".timeline-date-group .record-row")).toHaveCount(5);
  await assertNoHorizontalOverflow(page);
});

test("shows sleep start and end across midnight with hour and minute durations", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(new Date("2026-12-01T23:30:00+09:00"));
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "수면 시작", exact: true }).click();
  const banner = page.locator(".active-sleep-banner");
  await expect(banner).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-02T00:29:59+09:00"));
  await expect(banner).toContainText("59:59");

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const sleep = page.locator(".timeline-date-group .record-sleep");
  await expect(sleep.locator(".record-summary")).toContainText("59:59");
  await sleep.locator(".record-summary").click();
  await expect(sleep.locator(".record-expansion dt")).toHaveText(["시작 시각", "종료 시각", "기록한 사람"]);
  await expect(sleep.locator(".record-expansion dd")).toContainText(["23:30", "진행 중"]);

  await page.getByRole("button", { name: "홈", exact: true }).click();
  await page.clock.setFixedTime(new Date("2026-12-02T01:06:00+09:00"));
  await expect(banner).toContainText("1시간 36분");
  await banner.click();
  await expect(banner).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2026-12-02T01:07:00+09:00"));
  await page.getByRole("button", { name: "소변", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await expect(sleep.locator(".record-summary")).toContainText("1시간 36분");
  await sleep.locator(".record-summary").click();
  await expect(sleep.locator(".record-expansion dd")).toContainText(["23:30", "오늘 01:06"]);
  await assertNoHorizontalOverflow(page);

  const diaper = page.locator(".timeline-date-group .record-diaper");
  await diaper.locator(".record-summary").click();
  await expect(diaper.locator(".record-expansion dt")).toHaveText(["발생 시각", "기록한 사람"]);

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "최근 24시간", exact: true }).click();
  const flowSleepRecords = page.locator(".flow-sleep-records");
  await flowSleepRecords.locator("summary").click();
  await expect(flowSleepRecords.getByRole("button", { name: "12/1 23:30 ~ 12/2 01:06", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  await expect(page.getByRole("region", { name: "날짜별 기록" }).locator("summary").first()).toContainText("수면 합계 1시간 36분");
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  await page.getByRole("button", { name: "履歴", exact: true }).click();
  await expect(sleep.locator(".record-summary")).toContainText("1時間36分");
  await sleep.locator(".record-summary").click();
  await expect(sleep.locator(".record-expansion dt")).toHaveText(["開始時刻", "終了時刻", "記録者"]);
  await expect(sleep.locator(".record-expansion dd")).toContainText(["23:30", "今日 01:06"]);
  await assertNoHorizontalOverflow(page);
});

test("requires and preserves an explicit bottle milk type in Japanese", async ({ page }) => {
  await configureDevice(page, "ja", "dark");
  await onboard(page, "ja");

  await page.getByRole("button", { name: "哺乳びん", exact: true }).click();
  const formula = page.getByRole("button", { name: "ミルク", exact: true });
  const expressed = page.getByRole("button", { name: "搾母乳", exact: true });
  await expect(formula).toHaveAttribute("aria-pressed", "false");
  await expect(expressed).toHaveAttribute("aria-pressed", "false");
  await expressed.click();
  await page.locator(".amount-chips button").first().click();
  await expect(page.getByRole("button", { name: "哺乳びん授乳を記録", exact: true })).toBeEnabled();
  await assertNoHorizontalOverflow(page);
});

test("records and edits optional bottle feeding duration without mobile overflow", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await expect(page.locator(".amount-chips button")).toHaveText(["40ml", "80ml", "100ml", "120ml"]);
  await page.getByRole("button", { name: "분유", exact: true }).click();
  await page.locator(".amount-chips button").first().click();
  await page.getByLabel("젖병 수유 시간 분").fill("12");
  await page.getByLabel("젖병 수유 시간 초").fill("30");
  await assertNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const bottle = page.locator(".record-bottle").first();
  await expect(bottle).toContainText("12분 30초");
  await bottle.locator(".record-summary").click();
  await page.getByRole("button", { name: "기록 수정", exact: true }).click();
  await expect(page.getByLabel("젖병 수유 시간 분")).toHaveValue("12");
  await expect(page.getByLabel("젖병 수유 시간 초")).toHaveValue("30");
  await page.getByLabel("젖병 수유 시간 분").fill("10");
  await page.getByLabel("젖병 수유 시간 초").fill("0");
  await assertNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "수정 내용 저장", exact: true }).click();
  await expect(page.locator(".record-bottle").first()).toContainText("10분");
});

test("keeps record edit inputs large enough to avoid iPhone focus zoom", async ({ page }) => {
  const startedAt = new Date("2026-12-17T10:00:00+09:00").getTime();
  await page.clock.setFixedTime(startedAt);
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "모유 수유 시작", exact: true }).click();
  await page.getByRole("button", { name: "왼쪽 왼쪽부터", exact: true }).click();
  await expect(page.locator(".timer-clock small")).toHaveText("전체 00:00");
  await page.clock.setFixedTime(startedAt + 60_000);
  await expect(page.locator(".timer-clock small")).toHaveText("전체 01:00");
  await page.getByRole("button", { name: "수유 끝내기", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.locator(".record-breast .record-summary").first().click();
  await page.getByRole("button", { name: "기록 수정", exact: true }).click();

  const smallFields = await page.locator(".edit-sheet input, .edit-sheet select, .edit-sheet textarea").evaluateAll((fields) =>
    fields.filter((field) => parseFloat(getComputedStyle(field).fontSize) < 16).map((field) => field.outerHTML.slice(0, 120)),
  );
  expect(smallFields).toEqual([]);
  await page.getByLabel("1번째 구간 분").fill("6");
  await assertNoHorizontalOverflow(page);
});

test("loads older timeline records seven days at a time", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);

  await page.getByRole("button", { name: "소변", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.locator(".record-diaper .record-summary").first().click();
  await page.getByRole("button", { name: "기록 수정", exact: true }).click();

  const eightDaysAgo = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() - 8);
    const part = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T12:00`;
  });
  await page.getByLabel("발생 시각").fill(eightDaysAgo);
  await page.getByRole("button", { name: "수정 내용 저장", exact: true }).click();

  await page.getByRole("button", { name: "홈", exact: true }).click();
  await page.getByRole("button", { name: "대변", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();

  await expect(page.getByText("최근 7일", { exact: true })).toBeVisible();
  await expect(page.locator(".timeline-date-group .record-row")).toHaveCount(1);
  await page.getByRole("button", { name: "이전 7일 더 보기", exact: true }).click();
  await expect(page.getByText("최근 14일", { exact: true })).toBeVisible();
  await expect(page.locator(".timeline-date-group .record-row")).toHaveCount(2);
});

test("pages through empty weeks to an editable record outside the live snapshot", async ({ page }) => {
  await configureDevice(page);
  await page.clock.setFixedTime(new Date("2026-08-28T12:00:00+09:00"));
  await onboard(page);
  await page.getByRole("button", { name: "소변", exact: true }).click();
  await expect(page.locator(".record-diaper")).toHaveCount(1);
  await page.clock.setFixedTime(new Date("2027-01-01T18:35:00+09:00"));
  await page.reload();
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  const previous = page.getByRole("button", { name: "이전 7일" });
  const next = page.getByRole("button", { name: "다음 7일" });
  const latest = page.getByRole("button", { name: "최근 7일로" });
  const period = page.locator(".week-period");
  const selected = page.locator(".pattern-column.selected");
  await expect(period).toHaveText("12월 26일 – 1월 1일");
  await expect(next).toBeDisabled();
  await expect(latest).toHaveCount(0);
  await page.locator('[data-date="2026-12-28"] .pattern-day').click();
  await expect(previous).toBeEnabled();
  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(previous).toBeEnabled();
  await expect(previous).toBeFocused();
  await expect(selected).toHaveAttribute("data-date", "2026-12-21");
  await expect(page.getByText("이 기간에 남긴 기록이 없어요.")).toBeVisible();
  await expect(page.locator(".pattern-future")).toHaveCount(0);
  await page.getByRole("button", { name: "7일 평균 상세보기" }).click();
  const sheet = page.getByRole("dialog", { name: "7일 평균" });
  await expect(sheet).toContainText("12월 19일 – 12월 25일");
  await expect(sheet).not.toContainText("오늘은");
  await sheet.getByRole("button", { name: "닫기" }).click();
  await next.click();
  await expect(selected).toHaveAttribute("data-date", "2026-12-28");
  await page.getByRole("combobox", { name: "날짜 변경" }).selectOption("2027-01-01");
  for (let index = 0; index < 18; index++) await previous.click();
  await expect(selected).toHaveAttribute("data-date", "2026-08-28");
  await expect(page.getByText("첫 기록이 있는 주예요.")).toBeVisible();
  await expect(previous).toBeDisabled();
  await expect(selected.locator(".pattern-urine")).toHaveCount(1);
  await page.locator("#pattern-detail summary").getByText("소변", { exact: true }).click();
  await page.locator("#pattern-detail .pattern-record").filter({ hasText: "12:00" }).click();
  await expect(page.getByLabel("발생 시각")).toHaveValue("2026-08-28T12:00");
  await page.getByLabel("발생 시각").fill("2026-08-28T12:30");
  await page.getByRole("button", { name: "수정 내용 저장" }).click();
  await expect(page.locator("#pattern-detail")).toContainText("12:30");
  await latest.click();
  await expect(previous).toBeFocused();
  await expect(selected).toHaveAttribute("data-date", "2027-01-01");
  await expect(next).toBeDisabled();
  await assertNoHorizontalOverflow(page);
});

test("keeps an archived editor open across Tokyo midnight and releases the screen on close", async ({ page }) => {
  await configureDevice(page);
  await page.clock.install({ time: new Date("2026-08-28T12:00:00+09:00") });
  await onboard(page);
  await page.getByRole("button", { name: "소변", exact: true }).click();
  await expect(page.locator(".record-diaper")).toHaveCount(1);
  await page.clock.setSystemTime(new Date("2027-01-01T23:58:00+09:00"));
  await page.reload();
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  for (let index = 0; index < 18; index++) await page.getByRole("button", { name: "이전 7일" }).click();
  await expect(page.getByText("첫 기록이 있는 주예요.")).toBeVisible();
  await page.locator("#pattern-detail summary").getByText("소변", { exact: true }).click();
  await page.locator("#pattern-detail .pattern-record").first().click();
  const time = page.getByLabel("발생 시각");
  await time.fill("2026-08-28T12:31");
  await page.clock.fastForward(180_000);
  await expect(time).toHaveValue("2026-08-28T12:31");
  await page.getByRole("dialog").getByRole("button", { name: "닫기" }).click();
  await expect(page.locator(".analysis-screen")).not.toHaveAttribute("inert");
  await expect(page.locator(".pattern-column.selected")).toHaveAttribute("data-date", "2027-01-02");
  await page.getByRole("button", { name: "오늘", exact: true }).click();
});

test("keeps rolling 24-hour analysis and recording quality controls without the summary", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "최근 24시간", exact: true }).click();

  await expect(page.getByText("비교 준비 중", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "최근 24시간의 흐름", exact: true })).toBeVisible();
  await expect(page.locator(".analysis-scope, .analysis-metrics, .analysis-weight-entry")).toHaveCount(0);
  await expect(page.locator(".analysis-screen")).not.toContainText(/n=\d+/);

  await expect(page.getByText("기록을 많이 빠뜨렸나요?", { exact: true })).toBeVisible();
  await expect(page.getByText(/수유·기저귀·수면 기록 수치는 바뀌지 않아요/)).toBeVisible();
  await page.getByRole("button", { name: "지난 24시간 기록 누락 표시하기", exact: true }).click();
  await expect(page.getByText("기록 누락 기간 표시됨", { exact: true })).toBeVisible();
  await expect(page.getByText(/비교 기준에서 제외돼요/)).toBeVisible();
  await expect(page.getByRole("button", { name: "기록 누락 표시 취소", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "기록 누락 표시 취소", exact: true }).click();
  await expect(page.getByText("기록을 많이 빠뜨렸나요?", { exact: true })).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("shows analysis ranges without summary and trend charts and saves weight through Record", async ({ page }) => {
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "소변", exact: true }).click();
  await page.getByRole("button", { name: "분석", exact: true }).click();

  await expect(page.getByRole("button", { name: "오늘", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "오늘의 흐름", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /기저귀 · 소변/ })).toBeVisible();
  await expect(page.locator(".analysis-scope, .analysis-metrics, .analysis-weight-entry")).toHaveCount(0);
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "7일", exact: true }).click();
  await expect(page.getByRole("heading", { name: "주간 생활 패턴", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "7일간의 변화", exact: true })).toHaveCount(0);
  await expect(page.locator(".analysis-week, .trend-section, .trend-selection")).toHaveCount(0);
  await expect(page.locator(".analysis-scope, .analysis-metrics, .analysis-weight-entry")).toHaveCount(0);
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "기록", exact: true }).click();
  await expect(page.getByRole("heading", { name: "다른 기록", exact: true })).toBeVisible();
  await page.locator(".other-record-sheet input[type=number]").fill("3500");
  await page.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(page.locator(".other-record-sheet")).toBeHidden();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.getByRole("button", { name: "측정", exact: true }).click();
  await expect(page.locator(".record-measurement")).toContainText("3500g");

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await expect(page.getByRole("button", { name: "7일", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /체중 변화/ })).toHaveCount(0);
});

test("draws exact sleep spans and opens short or overlapping records from the flow list", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(new Date("2026-12-04T12:01:00+09:00"));
  await configureDevice(page);
  await onboard(page);
  const analysisTab = page.getByRole("button", { name: "분석", exact: true });
  await analysisTab.click();
  const summary = page.locator(".flow-sleep-records > summary");
  await expect(summary).toHaveCount(0);

  const at = (stamp: string) => Date.parse(`2026-12-${stamp}+09:00`);
  const rollingFrom = at("03T12:01:00");
  const todayFrom = at("04T00:00:00");
  const now = at("04T12:01:00");
  const times = [
    [at("03T13:30:00"), at("03T15:10:00")],
    [at("03T15:40:00"), at("03T16:40:00")],
    [at("03T20:00:00"), at("04T07:40:00")],
    [at("03T21:12:00"), at("03T21:22:00")],
    [at("03T21:12:00"), at("03T21:22:00")],
    [at("03T21:12:35"), at("03T21:22:35")],
    [at("04T09:35:00"), at("04T10:55:00")],
    [at("04T11:59:25"), at("04T11:59:45")],
    [at("04T12:00:20"), null],
  ] as const;
  await page.evaluate(({ times, rollingFrom, now, databaseName }) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["babies", "careEvents", "feedingDetails", "diaperDetails"], "readwrite");
      const babies = tx.objectStore("babies").getAll();
      babies.onsuccess = () => {
        const [baby] = babies.result;
        const add = (index: number, eventType: string, start: number, end: number | null = null, note: string | null = null) => {
          const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
          const occurredAt = new Date(start).toISOString();
          const endedAt = end === null ? null : new Date(end).toISOString();
          tx.objectStore("careEvents").add({ id, scopeId: baby.scopeId, babyId: baby.id, eventType, occurredAt, endedAt,
            note, version: 1, createdAt: occurredAt, updatedAt: endedAt ?? occurredAt, deletedAt: null });
          return id;
        };
        times.forEach(([start, end], index) => add(index, "SLEEP", start, end, index === 4 ? "두 번째로 저장한 기록" : null));
        const feeding = add(20, "FEEDING", rollingFrom, rollingFrom + 60_000);
        tx.objectStore("feedingDetails").add({ eventId: feeding, method: "BOTTLE", milkType: "FORMULA", offeredMl: 60, consumedMl: 60,
          amountKnown: true, durationSeconds: 60 });
        const diaper = add(21, "DIAPER", now - 1_000);
        tx.objectStore("diaperDetails").add({ eventId: diaper, hasUrine: true, hasStool: false,
          urineAmount: null, stoolAmount: null, stoolColor: null, stoolConsistency: null });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { times, rollingFrom, now, databaseName: "bebestat-local" });
  await page.reload();
  await analysisTab.click();
  await expect(summary).toHaveText("수면 기록 4건");

  const verifyGeometry = async (from: number) => {
    const plots = await page.locator(".analysis-flow").evaluate((chart) => {
      const sleep = chart.querySelector(".flow-sleep-band")!.parentElement!.getBoundingClientRect();
      const axis = [...chart.querySelectorAll(".flow-axis-track span")].map((tick, i, ticks) => {
        const { left, right, width } = tick.getBoundingClientRect();
        return i === 0 ? left : i === ticks.length - 1 ? right : left + width / 2;
      });
      const bands = [...chart.querySelectorAll(".flow-sleep-paint")].map((band) => {
        const { left, right } = band.getBoundingClientRect();
        return { left, right, clip: getComputedStyle(band).overflowX };
      });
      return { left: sleep.left, width: sleep.width, right: sleep.right, axis, bands };
    });
    const x = (timestamp: number) => plots.left + plots.width * (timestamp - from) / 86_400_000;
    const pixelTolerance = 0.5;
    plots.axis.forEach((tick, i) => expect(Math.abs(tick - x(from + i * 21_600_000))).toBeLessThan(pixelTolerance));
    const visible = times.filter(([, end]) => (end ?? now) > from);
    expect(plots.bands).toHaveLength(visible.length);
    visible.forEach(([start, end], i) => {
      const band = plots.bands[i];
      expect(Math.abs(band.left - x(Math.max(start, from)))).toBeLessThan(pixelTolerance);
      expect(Math.abs(band.right - x(end ?? now))).toBeLessThan(pixelTolerance);
      expect(band.clip).toBe("clip");
    });
    const ongoing = plots.bands.at(-1)!;
    expect(ongoing.right - ongoing.left).toBeLessThan(1);
    if (from === rollingFrom) {
      expect(plots.bands[0].right).toBeLessThan(plots.bands[1].left);
      expect(Math.abs(ongoing.right - plots.right)).toBeLessThan(pixelTolerance);
    }
    await assertNoHorizontalOverflow(page);
  };
  await verifyGeometry(todayFrom);

  const editor = page.getByRole("dialog", { name: "기록 수정" });
  const wideTarget = page.getByRole("button", { name: /^수면 · 12\/3 20:00/ });
  await expect(page.locator(".flow-sleep-target:visible")).toHaveCount(1);
  expect(Math.round((await wideTarget.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  expect(Math.round((await summary.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await wideTarget.click();
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(wideTarget).toBeFocused();

  await page.getByRole("button", { name: "최근 24시간", exact: true }).click();
  await expect(summary).toHaveText("수면 기록 9건");
  await verifyGeometry(rollingFrom);
  await expect(page.getByRole("button", { name: "분유 · 12:01" })).toBeVisible();
  const diaperTarget = page.getByRole("button", { name: "기저귀 · 소변 · 12:00" });
  await diaperTarget.click();
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(diaperTarget).toBeFocused();
  const narrowOverlap = (await page.locator(".flow-sleep-paint").nth(4).boundingBox())!;
  await page.mouse.click(narrowOverlap.x + narrowOverlap.width / 2, narrowOverlap.y + narrowOverlap.height / 2);
  await expect(editor).toBeHidden();
  await expect(summary).toBeFocused();
  await expect(page.getByRole("button", { name: "12/4 11:59:25 ~ 11:59:45", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "12/3 21:12:35 ~ 21:22:35 겹치는 수면 기록", exact: true })).toBeVisible();
  const duplicate = page.getByRole("button", { name: /겹치는 수면 기록 2$/ });
  expect(Math.round((await duplicate.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await duplicate.press("Enter");
  await expect(editor.getByLabel("메모 · 선택")).toHaveValue("두 번째로 저장한 기록");
  await editor.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(duplicate).toBeFocused();
  await page.getByRole("button", { name: "오늘", exact: true }).click();
  await expect(page.locator(".flow-sleep-records")).not.toHaveAttribute("open", "");
});

test("keeps Japanese dark analysis charts readable without mobile overflow", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-28T12:00:00+09:00"));
  await configureDevice(page, "ja", "dark");
  await onboard(page, "ja");
  await page.evaluate((databaseName) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["babies", "careEvents", "diaperDetails"], "readwrite");
      const babies = tx.objectStore("babies").getAll();
      babies.onsuccess = () => {
        const [baby] = babies.result;
        const add = (eventType: string, hour: string, endedAt: string | null) => {
          const id = crypto.randomUUID();
          const occurredAt = `2026-08-27T${hour}:00+09:00`;
          tx.objectStore("careEvents").add({ id, scopeId: baby.scopeId, babyId: baby.id, eventType, occurredAt, endedAt,
            note: null, version: 1, createdAt: occurredAt, updatedAt: endedAt ?? occurredAt, deletedAt: null });
          return id;
        };
        add("SLEEP", "08:00", "2026-08-27T10:00:00+09:00");
        const eventId = add("DIAPER", "09:00", null);
        tx.objectStore("diaperDetails").add({ eventId, hasUrine: false, hasStool: true,
          urineAmount: null, stoolAmount: null, stoolColor: null, stoolConsistency: null });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), "bebestat-local");
  await page.clock.setFixedTime(new Date("2026-08-29T12:00:00+09:00"));
  await page.reload();
  await page.getByRole("button", { name: "分析", exact: true }).click();
  await page.getByRole("button", { name: "7日", exact: true }).click();

  await expect(page.getByRole("heading", { name: "週間生活パターン" })).toBeVisible();
  const averageButton = page.getByRole("button", { name: "7日間の平均を見る", exact: true });
  await averageButton.click();
  const averageSheet = page.getByRole("dialog", { name: "7日間の平均", exact: true });
  await expect(averageSheet.locator("h4")).toHaveText(["睡眠", "起きている時間", "授乳間隔"]);
  await averageSheet.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.locator(".pattern-legend")).toContainText("記録された睡眠");
  await expect(page.getByRole("heading", { name: "7日間の変化", exact: true })).toHaveCount(0);
  await expect(page.locator(".analysis-scope, .analysis-metrics, .analysis-weight-entry")).toHaveCount(0);
  await expect(page.locator(".prototype-root")).toHaveAttribute("data-theme", "dark");
  await assertNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 320, height: 620 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "32px"; });
  const dateLabelsFit = await page.locator(".pattern-day").evaluateAll((labels) => labels.every((label) =>
    Array.from(label.children).every((child) => child.getBoundingClientRect().width <= label.getBoundingClientRect().width + 0.5)));
  expect(dateLabelsFit).toBe(true);
  await averageButton.click();
  expect(await averageSheet.evaluate((sheet) => sheet.scrollWidth)).toBe(320);
  await assertNoHorizontalOverflow(page);
  await averageSheet.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(page.getByRole("img", { name: /目盛りは3時間間隔/ }).locator(".pattern-hours span")).toHaveCount(9);
  await expect(page.locator(".pattern-legend").getByText("うんち", { exact: true })).toBeVisible();
  const date = page.getByRole("combobox", { name: "日付を変更" });
  await expect(date.locator('option[value="2026-08-27"]')).toContainText("利用開始前");
  await date.selectOption("2026-08-27");
  const track = page.locator('.pattern-column.selected[data-date="2026-08-27"] .pattern-track');
  const sticker = track.locator(".pattern-stool");
  await expect(sticker).toBeVisible();
  await expect(sticker).toHaveCSS("background-image", /data:image\/png;base64,/);
  const [stoolBox, sleepBox] = await Promise.all([sticker.boundingBox(), track.locator(".pattern-sleep").boundingBox()]);
  expect(stoolBox!.y).toBeGreaterThan(sleepBox!.y);
  expect(stoolBox!.y + stoolBox!.height).toBeLessThan(sleepBox!.y + sleepBox!.height);
  const details = page.getByRole("region", { name: "日付ごとの記録" });
  await details.locator("summary").getByText("うんち", { exact: true }).click();
  await expect(details.getByRole("button", { name: /09:00.*うんち/ })).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("credits automatic night sleep to its wake date and allows an override only in the Timeline", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(new Date("2026-11-25T12:00:00+09:00"));
  await configureDevice(page, "ko", "dark");
  await onboard(page);
  await expect(page.locator(".bottom-nav")).toHaveCSS("background-color", "rgb(24, 26, 30)");
  await page.clock.setFixedTime(new Date("2026-12-01T19:30:22+09:00"));

  await page.getByRole("button", { name: "수면 시작", exact: true }).click();
  const activeSleep = page.locator(".active-sleep-card");
  await expect(activeSleep).toBeVisible();
  await expect(activeSleep).toContainText("19:30 시작");
  await expect(activeSleep.getByRole("group", { name: "수면 분류" })).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2026-12-02T01:02:22+09:00"));
  const editor = page.getByRole("dialog", { name: "수면 기록 수정" });
  const presets = editor.getByRole("group", { name: "수면 분류" });
  const editorNight = presets.getByRole("button", { name: "밤잠", exact: true });
  const editorNap = presets.getByRole("button", { name: "낮잠", exact: true });
  const resetKind = editor.getByRole("button", { name: "자동 분류로 되돌리기", exact: true });
  const save = editor.getByRole("button", { name: "수정 내용 저장", exact: true });
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const summary = page.locator(".timeline-date-group .record-sleep .record-summary");
  const edit = page.locator(".timeline-date-group .record-sleep").getByRole("button", { name: "기록 수정", exact: true });
  await summary.click();
  await edit.click();
  await expect(presets.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(resetKind).toHaveCount(0);
  await editor.getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  const details = page.getByRole("region", { name: "날짜별 기록" });
  await expect(details.locator("summary").first()).toContainText("수면 진행 중");
  await expect(details.locator("summary").first()).toContainText("5시간 32분");
  await details.locator("summary").getByText("수면", { exact: true }).click();
  await expect(details).toContainText("12/1 19:30 ~ 현재");
  await expect(details.getByText(/수면 합계/)).toHaveCount(0);
  const ongoingBars = page.locator(".pattern-track .pattern-sleep.ongoing");
  await expect(ongoingBars).toHaveCount(2);
  await expect(ongoingBars.first()).toHaveCSS("background-color", "rgb(216, 203, 243)");
  await expect(ongoingBars.first()).toHaveCSS("border-top-width", "0px");
  await expect(ongoingBars.first()).toHaveCSS("background-image", /repeating-linear-gradient/);
  await page.getByRole("combobox", { name: "날짜 변경" }).selectOption("2026-12-01");
  const chartSleep = details.getByRole("list", { name: "이 날짜의 차트에만 표시된 수면 구간" });
  await expect(chartSleep).toHaveText("19:30 ~ 24:00 · 수면 진행 중");
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await page.clock.setFixedTime(new Date("2026-12-02T06:30:22+09:00"));
  const banner = page.locator(".active-sleep-banner");
  await expect(banner).toContainText("11시간 0분");
  await banner.click();
  await expect(activeSleep).toHaveCount(0);
  await expect(page.locator(".snackbar").getByRole("button")).toHaveCount(0);

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await expect(summary).toContainText("밤잠");
  await expect(summary).toContainText("11시간 0분");
  await summary.click();
  await expect(page.locator(".record-sleep .record-expansion dd")).toContainText(["19:30", "오늘 06:30"]);

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  const date = page.getByRole("combobox", { name: "날짜 변경" });
  await expect(date).toHaveValue("2026-12-02");
  await expect(details).toContainText("수면 합계 11시간 0분");
  await expect(details).toContainText("밤잠 11시간");
  await details.locator("summary").getByText("수면", { exact: true }).click();
  const interval = details.getByRole("button", { name: /밤잠.*12\/1 19:30 ~ 12\/2 06:30/ });
  await expect(interval).toBeVisible();
  expect(await date.evaluate((select) => {
    const arrow = select.nextElementSibling!.getBoundingClientRect();
    return select.getBoundingClientRect().right - arrow.right;
  })).toBeGreaterThanOrEqual(10);
  await date.selectOption("2026-12-01");
  await expect(details.locator("summary").first()).toContainText("차트에만 표시");
  await expect(details.getByText("차트에는 수면 막대가 있지만, 이 날짜에 합산되는 수면은 없어요.")).toBeVisible();
  await expect(chartSleep).toHaveText("19:30 ~ 24:00");
  await expect(page.locator('.pattern-column[data-date="2026-12-01"] .pattern-sleep')).toHaveCount(1);
  await date.selectOption("2026-12-02");
  await interval.click();
  await expect(editor).toBeVisible();
  await expect(presets).toHaveCount(0);
  await editor.getByRole("button", { name: "닫기", exact: true }).click();

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await summary.click();
  await edit.click();
  await expect(editorNight).toHaveAttribute("aria-pressed", "true");
  await expect(resetKind).toHaveCount(0);
  expect(await presets.getByRole("button").evaluateAll((buttons) => buttons.every((button) => button.getBoundingClientRect().height >= 44))).toBe(true);
  const endField = editor.getByLabel("종료 시각", { exact: true });
  await endField.fill("2026-12-02T00:00");
  await expect(editorNap).toHaveAttribute("aria-pressed", "true");
  await endField.fill("2026-12-02T06:30");
  await expect(editorNight).toHaveAttribute("aria-pressed", "true");
  await editor.getByLabel("메모 · 선택").fill("자동 분류 메모");
  await save.click();
  await expect(editor).toHaveCount(0);

  const persistedKind = async (change?: "clear" | "invalid") => page.evaluate(({ operation, databaseName }) => new Promise<string | null>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction("careEvents", operation ? "readwrite" : "readonly");
      const events = transaction.objectStore("careEvents");
      const read = events.getAll();
      transaction.oncomplete = () => { db.close(); resolve(read.result[0].sleepKind ?? null); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      read.onsuccess = () => {
        if (operation) events.put({ ...read.result[0], sleepKind: operation === "clear" ? null : "INVALID" });
      };
    };
  }), { operation: change, databaseName: "bebestat-local" });
  expect(await persistedKind()).toBeNull();
  await edit.click();
  await editorNight.click();
  await save.click();
  await edit.click();
  await editorNight.click();
  // Apply the category clear that a remote pull could deliver while this sheet is open.
  await persistedKind("clear");
  expect(await persistedKind()).toBeNull();
  await expect(editorNight).toHaveAttribute("aria-pressed", "true");
  await save.click();
  await expect.poll(() => persistedKind()).toBe("NIGHT");

  await edit.click();
  await editorNap.click();
  await editor.getByLabel("메모 · 선택").fill("수정한 수면 메모");
  await save.click();
  await expect(summary).toContainText("낮잠");
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await details.locator("summary").getByText("수면", { exact: true }).click();
  await expect(details.getByText("차트에는 수면 막대가 있지만, 이 날짜에 합산되는 수면은 없어요.")).toBeVisible();
  await date.selectOption("2026-12-01");
  await expect(details.getByRole("button", { name: /낮잠.*12\/1 19:30 ~ 12\/2 06:30/ })).toBeVisible();

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await summary.click();
  await edit.click();
  await expect(editorNap).toHaveAttribute("aria-pressed", "true");
  await expect(editor.getByLabel("메모 · 선택")).toHaveValue("수정한 수면 메모");
  await resetKind.click();
  await expect(editorNight).toBeFocused();
  await expect(editorNight).toHaveAttribute("aria-pressed", "true");
  await expect(resetKind).toHaveCount(0);
  await save.click();
  await expect.poll(() => persistedKind()).toBeNull();
  await expect(summary).toContainText("밤잠");

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await details.locator("summary").getByText("수면", { exact: true }).click();
  await expect(interval).toBeVisible();
  await expect(details).toContainText("수면 합계 11시간 0분");
  await assertNoHorizontalOverflow(page);

  await persistedKind("invalid");
  await page.reload();
  await page.getByRole("button", { name: "확인 필요한 기록 보기", exact: true }).click();
  await expect(page.locator(".data-issue-item")).toContainText("기록을 열고 저장하면 자동 분류로 돌아가요.");
  await page.getByRole("button", { name: "수정하기", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(presets).toHaveCount(0);
  await save.click();
  await expect(page.getByText("현재 값 문제는 모두 정리됐어요", { exact: true })).toBeVisible();
  await expect.poll(() => persistedKind()).toBeNull();
});

test("corrects an open sleep from the Timeline and requires an end for completed sleep", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-05T14:00:00+09:00"));
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "수면 시작", exact: true }).click();
  await expect(page.locator(".active-sleep-banner")).toContainText("14:00 시작");

  const timeline = page.getByRole("button", { name: "타임라인", exact: true });
  const row = page.locator(".timeline-date-group .record-sleep");
  const openEditor = async () => {
    await row.locator(".record-summary[aria-expanded=false]").click();
    await row.getByRole("button", { name: "기록 수정", exact: true }).click();
  };
  const editor = page.getByRole("dialog", { name: "수면 기록 수정" });
  const start = editor.getByLabel("시작 시각", { exact: true });
  const end = editor.getByLabel("종료 시각", { exact: true });
  const save = editor.getByRole("button", { name: "수정 내용 저장", exact: true });
  await timeline.click();
  await openEditor();
  await expect(editor.getByText("진행 중", { exact: true })).toBeVisible();
  await expect(end).toHaveCount(0);
  await start.fill("2026-12-05T13:45");
  await save.click();
  await expect(editor).toHaveCount(0);
  await expect(row.locator(".record-summary")).toContainText("15:00 · 수면 중");
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(page.locator(".active-sleep-banner")).toContainText("13:45 시작");

  await timeline.click();
  await openEditor();
  const other = await page.context().newPage();
  const wakeTime = new Date("2026-12-05T14:30:00+09:00");
  await other.clock.setFixedTime(wakeTime);
  await other.goto("/");
  await other.locator(".active-sleep-banner").click();
  await expect(other.locator(".active-sleep-banner")).toHaveCount(0);
  await other.close();
  await page.clock.setFixedTime(wakeTime);
  await expect(editor.getByText("2026/12/05 14:30", { exact: true })).toBeVisible();
  await start.fill("2026-12-05T13:40");
  await save.click();
  await expect(editor).toHaveCount(0);
  await row.getByRole("button", { name: "기록 수정", exact: true }).click();
  await expect(start).toHaveValue("2026-12-05T13:40");
  await expect(end).toHaveValue("2026-12-05T14:30");
  await end.fill("");
  await save.click();
  await expect(editor.getByRole("alert")).toHaveText("종료 시각을 입력해 주세요.");
  await expect(end).toHaveAttribute("aria-invalid", "true");
  await editor.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(row.getByText("14:30", { exact: true })).toBeVisible();
});

test("previews automatic sleep classification after another tab changes the interval", async ({ page }) => {
  const wakeTime = new Date("2026-12-02T00:00:22+09:00");
  await page.clock.setFixedTime(new Date("2026-12-01T19:30:22+09:00"));
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "수면 시작", exact: true }).click();
  await expect(page.locator(".active-sleep-card")).toContainText("19:30 시작");
  await page.clock.setFixedTime(wakeTime);
  await page.locator(".active-sleep-banner").click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const summary = page.locator(".timeline-date-group .record-sleep .record-summary");
  const edit = page.getByRole("button", { name: "기록 수정", exact: true });
  const editor = page.getByRole("dialog", { name: "수면 기록 수정" });
  const save = editor.getByRole("button", { name: "수정 내용 저장", exact: true });
  const night = editor.getByRole("button", { name: "밤잠", exact: true });
  const nap = editor.getByRole("button", { name: "낮잠", exact: true });
  const reset = editor.getByRole("button", { name: "자동 분류로 되돌리기", exact: true });
  await summary.click();
  await edit.click();
  await expect(editor.getByLabel("종료 시각", { exact: true })).toHaveValue("2026-12-02T00:00");
  await expect(night).toHaveAttribute("aria-pressed", "true");
  await night.click();
  await save.click();
  await edit.click();
  await expect(reset).toBeVisible();

  const other = await page.context().newPage();
  await other.clock.setFixedTime(wakeTime);
  await other.goto("/");
  await other.getByRole("button", { name: "타임라인", exact: true }).click();
  await other.locator(".timeline-date-group .record-sleep .record-summary").click();
  await other.getByRole("button", { name: "기록 수정", exact: true }).click();
  await other.getByLabel("종료 시각", { exact: true }).fill("2026-12-01T23:59");
  await other.getByRole("button", { name: "수정 내용 저장", exact: true }).click();
  await expect(summary).toContainText("4시간 28분");
  await other.close();

  await reset.click();
  await expect(nap).toHaveAttribute("aria-pressed", "true");
  await save.click();
  await expect(summary).toContainText("낮잠");
  await edit.click();
  await expect(editor.getByLabel("종료 시각", { exact: true })).toHaveValue("2026-12-01T23:59");
  await expect(reset).toHaveCount(0);
});

test("numbers naps by start day in both Timeline filters only", async ({ page }) => {
  const at = (time: string) => page.clock.setFixedTime(new Date(`2026-12-${time}:00+09:00`));
  await at("01T12:00");
  await configureDevice(page);
  await onboard(page);
  const banner = page.locator(".active-sleep-banner");
  for (const start of ["01T12", "02T09", "02T13"]) {
    await at(`${start}:00`);
    await page.getByRole("button", { name: "수면 시작", exact: true }).click();
    await expect(banner).toBeVisible();
    await at(`${start}:30`);
    await banner.click();
    await expect(banner).toHaveCount(0);
  }
  await expect(page.locator(".screen-home .record-sleep .record-copy strong")).toHaveText(["낮잠", "낮잠", "낮잠"]);
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const titles = page.locator(".timeline-date-group .record-sleep .record-copy strong");
  await expect(titles).toHaveText(["낮잠2", "낮잠1", "낮잠1"]);
  await page.getByRole("button", { name: "수면", exact: true }).click();
  await expect(titles).toHaveText(["낮잠2", "낮잠1", "낮잠1"]);
});

test("can override sleep from a paginated Timeline date outside the main snapshot", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00+09:00"));
  await configureDevice(page, "ja", "dark");
  await onboard(page, "ja");
  await page.getByRole("button", { name: "睡眠開始", exact: true }).click();
  const banner = page.locator(".active-sleep-banner");
  await expect(banner).toContainText("12:00開始");
  await page.clock.setFixedTime(new Date("2026-12-01T13:00:00+09:00"));
  await expect(banner).toContainText("1時間0分");
  await banner.click();
  await expect(banner).toHaveCount(0);

  await page.clock.setFixedTime(new Date("2027-04-05T12:00:00+09:00"));
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();
  await page.getByRole("button", { name: "履歴", exact: true }).click();
  const older = page.getByRole("button", { name: "さらに前の7日間を表示", exact: true });
  for (let days = 14; days <= 126; days += 7) {
    await older.click();
    await expect(page.locator(".timeline-range-label")).toHaveText(`直近${days}日間`);
  }
  const record = page.locator(".timeline-date-group .record-sleep");
  await expect(record.locator(".record-copy strong")).toHaveText("昼寝1");
  await record.locator(".record-summary").click();
  await record.getByRole("button", { name: "記録を編集", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "睡眠記録を編集" });
  await expect(editor.getByRole("button", { name: "昼寝", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(editor.getByRole("button", { name: "自動分類に戻す", exact: true })).toHaveCount(0);
  await editor.getByRole("button", { name: "夜の睡眠", exact: true }).click();
  await editor.getByRole("button", { name: "変更を保存", exact: true }).click();
  await expect(record).toContainText("夜の睡眠");
});

test("dismisses the weekly average sheet from its title and scrolls its body independently", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 320, height: 520 });
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  const opener = page.getByRole("button", { name: "7일 평균 상세보기", exact: true });
  const sheet = page.getByRole("dialog", { name: "7일 평균", exact: true });
  const close = sheet.getByRole("button", { name: "닫기", exact: true });
  const handle = sheet.locator(".pattern-average-drag");
  const body = sheet.locator(".pattern-average-body");
  const scrollY = () => page.evaluate(() => window.scrollY);
  const drag = (target: Locator, dx: number, dy: number, eventType = "touchend", identifier = 1) =>
    target.evaluate((element, { dx, dy, eventType, identifier }) => {
      const { x, y } = element.getBoundingClientRect();
      const start = { identifier: 1, clientX: x + 10, clientY: y + 10 };
      const end = { identifier, clientX: x + 10 + dx, clientY: y + 10 + dy };
      // Desktop WebKit does not expose the Touch constructor.
      element.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true }), { touches: [start], changedTouches: [start] }));
      element.dispatchEvent(Object.assign(new Event(eventType, { bubbles: true }), { touches: [], changedTouches: [end] }));
    }, { dx, dy, eventType, identifier });

  await opener.click();
  await expect(close).toBeFocused();
  expect((await sheet.boundingBox())?.width).toBe(320);
  await page.locator(".bottom-nav button").first().evaluate((button) => button.focus());
  await expect(close).toBeFocused();
  const backgroundY = await scrollY();
  await drag(handle, 100, 30);
  await drag(handle, 0, -90);
  await drag(handle, 0, 90, "touchcancel");
  await drag(handle, 0, 90, "touchend", 2);
  await drag(body, 0, 90);
  await expect(sheet).toBeVisible();
  expect(await scrollY()).toBe(backgroundY);

  // Resizing the root font can reflow the page before the wheel input.
  await page.evaluate(() => { document.documentElement.style.fontSize = "32px"; });
  const bodyBox = (await body.boundingBox())!;
  await page.mouse.move(bodyBox.x + bodyBox.width / 2, bodyBox.y + bodyBox.height / 2);
  const wheelStart = await body.evaluate((element) => ({ backgroundY: window.scrollY, bodyY: element.scrollTop }));
  await page.mouse.wheel(0, 250);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(wheelStart.bodyY);
  expect(await scrollY()).toBe(wheelStart.backgroundY);
  await expect(close).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.keyboard.press("Escape");
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
  await opener.click();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(0);
  await page.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });

  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    const header = (await handle.boundingBox())!;
    const x = header.x + 24;
    const y = header.y + 18;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 90 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else {
    await drag(handle, 0, 90);
  }
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test("suppresses pointer-triggered focus outlines on weekly average trigger and close button while preserving keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await configureDevice(page);
  await onboard(page);
  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();

  const opener = page.getByRole("button", { name: "7일 평균 상세보기", exact: true });
  const sheet = page.getByRole("dialog", { name: "7일 평균", exact: true });
  const close = sheet.getByRole("button", { name: "닫기", exact: true });

  await opener.click();
  await expect(sheet).toBeVisible();
  await expect(close).toBeFocused();
  await expect(close).toHaveAttribute("data-pointer-focus", "true");
  await expect(close).toHaveCSS("outline-style", "none");

  await close.click();
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
  await expect(opener).toHaveAttribute("data-pointer-focus", "true");
  await expect(opener).toHaveCSS("outline-style", "none");

  // Reopening immediately via keyboard (without Tab) must restore keyboard focus indication.
  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await expect(close).toBeFocused();
  await expect(close).not.toHaveAttribute("data-pointer-focus", "true");

  await page.keyboard.press("Escape");
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
  await expect(opener).not.toHaveAttribute("data-pointer-focus", "true");

  // Pointer open followed by Escape close must also keep keyboard focus indication on opener.
  await opener.click();
  await expect(sheet).toBeVisible();
  await expect(close).toHaveAttribute("data-pointer-focus", "true");
  await page.keyboard.press("Escape");
  await expect(sheet).not.toBeVisible();
  await expect(opener).toBeFocused();
  await expect(opener).not.toHaveAttribute("data-pointer-focus", "true");
});

test("compares seven days on one timeline and opens the selected day's sleep record", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(new Date("2026-08-20T12:00:00+09:00"));
  await configureDevice(page);
  await onboard(page);
  await expect(page.locator(".bottom-nav")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.getByRole("button", { name: "모유 수유 시작", exact: true })).toHaveCSS("background-color", "rgb(221, 238, 201)");
  await expect(page.getByRole("button", { name: "소변", exact: true })).toHaveCSS("background-color", "rgb(255, 240, 188)");
  await page.evaluate((databaseName) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(databaseName);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["babies", "careEvents", "feedingDetails", "diaperDetails", "healthObservationItems", "extraCareEvents", "solidFoodEvents"], "readwrite");
      const babies = tx.objectStore("babies").getAll();
      babies.onsuccess = () => {
        const [baby] = babies.result;
        const add = (eventType: string, start: string, end?: string, name?: string) => {
          const id = crypto.randomUUID();
          const occurredAt = new Date(`2026-08-${start}:00+09:00`).toISOString();
          const endedAt = end ? new Date(`2026-08-${end}:00+09:00`).toISOString() : null;
          const table = eventType === "SOLID_FOOD" ? "solidFoodEvents" : eventType === "SUPPLEMENT" ? "extraCareEvents" : "careEvents";
          tx.objectStore(table).add({ id, scopeId: baby.scopeId, babyId: baby.id, eventType, occurredAt, endedAt,
            ...(name ? { extra: { kind: eventType, name } } : {}),
            note: null, version: 1, createdAt: occurredAt, updatedAt: endedAt ?? occurredAt, deletedAt: null });
          return id;
        };
        add("SLEEP", "24T12:00", "24T12:00");
        add("SLEEP", "25T12:00", "25T12:00");
        add("SLEEP", "25T23:00", "26T05:00");
        add("SLEEP", "26T08:00", "26T10:00");
        add("SLEEP", "26T08:55", "26T09:05");
        add("SLEEP", "28T21:00", "29T06:00");
        for (const at of ["26T06:00", "26T09:00", "28T23:40", "29T02:10"]) {
          const eventId = add("FEEDING", at);
          tx.objectStore("feedingDetails").add({ eventId, method: "BOTTLE", milkType: "FORMULA", offeredMl: 60, consumedMl: 60,
            amountKnown: true, durationSeconds: null });
        }
        for (const [at, hasStool, hasUrine] of [
          ["24T23:59", true, false], ["25T00:00", true, false], ["26T09:00", true, true],
          ["26T09:05", true, false], ["26T10:00", false, true], ["28T09:30", true, false],
        ] as const) {
          const eventId = add("DIAPER", at);
          tx.objectStore("diaperDetails").add({ eventId, hasStool, hasUrine,
            urineAmount: null, stoolAmount: null, stoolColor: null, stoolConsistency: null });
        }
        add("SOLID_FOOD", "26T09:00", undefined, "쌀미음");
        add("SUPPLEMENT", "26T09:00", undefined, "비타민 D");
        add("SUPPLEMENT", "26T09:04", undefined, "철분");
        const marker = add("OBSERVATION", "28T18:00");
        tx.objectStore("healthObservationItems").add({ id: crypto.randomUUID(), eventId: marker, code: "RECORDING_INCOMPLETE", value: "PRESENT" });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), "bebestat-local");
  await page.clock.setFixedTime(new Date("2026-08-29T12:00:00+09:00"));
  await page.reload();
  await expect(page.locator(".screen-home")).toBeVisible();

  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/(api|rest\/v1|auth\/v1)\//.test(new URL(request.url()).pathname)) apiRequests.push(request.url());
  });
  await page.getByRole("button", { name: "분석", exact: true }).click();
  const sevenDays = page.getByRole("button", { name: "7일", exact: true });
  await sevenDays.click();
  await expect(sevenDays).toHaveAttribute("aria-pressed", "true");
  await expect(sevenDays).toHaveCSS("box-shadow", /inset/);
  const weekly = page.getByRole("region", { name: "주간 생활 패턴" });
  const openAverage = weekly.getByRole("button", { name: "7일 평균 상세보기", exact: true });
  const average = weekly.getByRole("dialog", { name: "7일 평균", exact: true });
  await expect(average).not.toBeVisible();
  await openAverage.click();
  await expect(average.locator("h4")).toHaveText(["수면", "깨어 있는 시간", "수유 간격"]);
  await expect(average.locator(".pattern-average-value > strong")).toHaveText(["8시간 0분", "3시간 0분", "3시간 0분"]);
  await expect(average.locator("h5")).toHaveText(["낮잠", "밤잠"]);
  await expect(average.locator("dd")).toHaveText(["2시간 0분", "1회", "2시간 0분", "6시간 0분"]);
  await expect(average).not.toContainText(/\d+개 구간|\d+일 기준/);
  await average.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(openAverage).toBeFocused();
  await expect(weekly.locator(".pattern-column")).toHaveCount(7);
  const chart = weekly.getByRole("img", { name: /눈금은 3시간 간격/ });
  await expect(chart.locator(".pattern-hours span")).toHaveText(["00", "03", "06", "09", "12", "15", "18", "21", "24"]);
  await expect(chart.locator(".pattern-guides i")).toHaveCount(9);
  await expect(chart.locator(".pattern-guides .minor")).toHaveCount(4);
  const maxGuideDrift = await chart.evaluate((element) => {
    const guides = element.querySelectorAll(".pattern-guides i");
    return Math.max(...Array.from(element.querySelectorAll(".pattern-hours span"), (label, index) => {
      const box = label.getBoundingClientRect();
      const guide = guides[index].getBoundingClientRect();
      return Math.abs(box.y + box.height / 2 - guide.y - guide.height / 2);
    }));
  });
  expect(maxGuideDrift).toBeLessThanOrEqual(1);
  await expect(weekly.locator(".pattern-legend").getByText("소변", { exact: true })).toBeVisible();
  await expect(weekly.locator(".pattern-legend").getByText("대변", { exact: true })).toBeVisible();
  await expect(weekly.locator(".pattern-legend").getByText("기록된 수면", { exact: true })).toBeVisible();
  await expect(chart.locator(".pattern-stool")).toHaveCount(5);
  for (const day of ["24", "25"]) {
    const track = chart.locator(`.pattern-column[data-date="2026-08-${day}"] .pattern-track`);
    const [stoolBox, trackBox] = await Promise.all([track.locator(".pattern-stool").boundingBox(), track.boundingBox()]);
    const edgeOffset = day === "24" ? trackBox!.y + trackBox!.height - (stoolBox!.y + stoolBox!.height) : stoolBox!.y - trackBox!.y;
    expect(edgeOffset).toBeGreaterThanOrEqual(-0.5);
    expect(edgeOffset).toBeLessThanOrEqual(2);
  }
  await expect(weekly.locator(".pattern-track .pattern-incomplete")).toHaveCount(2);
  const todayTrack = weekly.locator('.pattern-column[data-date="2026-08-29"] .pattern-track');
  await expect(todayTrack.locator(".pattern-sleep")).toHaveCount(1);
  await expect(todayTrack.locator(".pattern-sleep")).toHaveCSS("background-color", "rgb(216, 203, 243)");
  await expect(todayTrack.locator(".pattern-sleep")).toHaveCSS("border-top-width", "0px");
  await expect(todayTrack.locator(".pattern-feeding")).toHaveCount(1);
  const date = weekly.getByRole("combobox", { name: "날짜 변경" });
  await expect(date).toHaveValue("2026-08-29");
  await expect(date.locator('option[value="2026-08-24"]')).not.toContainText("기록 없음");
  const details = weekly.getByRole("region", { name: "날짜별 기록" });
  await expect(details.locator("summary > strong")).toHaveText(["수면", "수유", "소변", "대변", "이유식・간식", "영양제"]);
  await expect(details.locator("summary").first()).toContainText("수면 합계 9시간 0분");
  const sleepPeriod = details.getByText("8/28 21:00 ~ 8/29 06:00", { exact: true });
  await expect(sleepPeriod).toBeHidden();
  await details.locator("summary").getByText("수면", { exact: true }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = "32px"; });
  await expect(sleepPeriod).toBeVisible();
  expect(await sleepPeriod.evaluate((period) => period.getBoundingClientRect().right <= (period.closest("button")?.getBoundingClientRect().right ?? 0))).toBe(true);
  await assertNoHorizontalOverflow(page);
  await page.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
  await details.locator("summary").getByText("수유", { exact: true }).click();
  await expect(details.locator(".pattern-feeding-columns span")).toHaveText(["수유 시작 시각", "이전 수유와의 간격"]);
  const feeding = details.getByRole("button", { name: /수유 시작 시각\s+02:10.*이전 수유와의 간격\s+2시간 30분/ });
  await expect(feeding).toBeVisible();
  await expect(feeding.getByText("전날 23:40", { exact: true })).toBeVisible();
  await feeding.click();
  const feedingEdit = page.getByRole("dialog", { name: "기록 수정" });
  await expect(feedingEdit.getByLabel("발생 시각", { exact: true })).toHaveValue("2026-08-29T02:10");
  await feedingEdit.getByRole("button", { name: "닫기", exact: true }).click();
  await date.selectOption("2026-08-24");
  await expect(details.locator("summary").first()).toContainText("수면 합계 0분");
  await expect(details.getByRole("button", { name: /낮잠.*12:00 ~ 12:00/ })).toBeVisible();
  await date.selectOption("2026-08-25");
  await expect(details.getByRole("button", { name: /낮잠.*12:00 ~ 12:00/ })).toBeVisible();
  await expect(details.getByRole("list", { name: "이 날짜의 차트에만 표시된 수면 구간" })).toHaveText("23:00 ~ 24:00");
  await date.selectOption("2026-08-27");
  await expect(weekly.locator(".pattern-column.selected")).toHaveAttribute("data-date", "2026-08-27");
  await expect(weekly.locator("#pattern-detail")).toContainText("수면 기록 없음");
  await date.selectOption("2026-08-28");
  await expect(weekly.locator("#pattern-detail")).toContainText("사이에 기록 누락 표시가 있어요.");
  await expect(weekly.locator("#pattern-detail")).toContainText("62시간 40분");
  const incompleteDay = chart.locator('.pattern-column[data-date="2026-08-28"]');
  await expect(incompleteDay.locator(".pattern-day")).toContainText("누락");
  await expect(incompleteDay.locator(".pattern-stool")).toHaveCount(1);
  await details.locator("summary").getByText("대변", { exact: true }).click();
  await expect(details.getByRole("button", { name: /09:30.*대변/ })).toBeVisible();
  await date.selectOption("2026-08-26");
  await openAverage.click();
  await expect(average.locator(".pattern-average-value > strong")).toHaveText(["8시간 0분", "3시간 0분", "3시간 0분"]);
  await average.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(details.getByRole("button", { name: /수유 시작 시각\s+09:00/ })).not.toContainText("06:00");
  await expect(details.getByText("앞선 수유 기록 없음")).toBeVisible();
  const overlappingTrack = chart.locator('.pattern-column[data-date="2026-08-26"] .pattern-track');
  await expect(overlappingTrack.locator(".pattern-feeding")).toHaveCount(2);
  const stoolMarkers = overlappingTrack.locator(".pattern-stool");
  await expect(stoolMarkers).toHaveCount(2);
  await expect(stoolMarkers.first()).toHaveCSS("background-image", /data:image\/png;base64/);
  await expect(overlappingTrack.locator(".pattern-pill b")).toHaveText("2");
  const intersection = await overlappingTrack.evaluate((track) => {
    const column = track.getBoundingClientRect();
    const boxes = [".pattern-urine", ".pattern-stool", ".pattern-solid-food", ".pattern-pill"]
      .map((selector) => track.querySelector(selector)!.getBoundingClientRect());
    const pillCount = track.querySelector(".pattern-pill b")!.getBoundingClientRect();
    return {
      ordered: boxes.every((box, i) => box.left >= column.left && box.right <= column.right
        && (!i || box.left > boxes[i - 1].right)),
      countInColumn: pillCount.left >= column.left && pillCount.right <= column.right,
      verticalDrift: Math.max(...boxes.map((box) => Math.abs(box.y + box.height / 2 - boxes[0].y - boxes[0].height / 2))),
    };
  });
  expect(intersection.ordered).toBe(true);
  expect(intersection.countInColumn).toBe(true);
  expect(intersection.verticalDrift).toBeLessThanOrEqual(1);
  for (const fontSize of ["16px", "32px"]) {
    await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, fontSize);
    const placement = await overlappingTrack.evaluate((track) => {
      const stool = track.querySelector(".pattern-stool")!.getBoundingClientRect();
      const urine = track.querySelector(".pattern-urine")!.getBoundingClientRect();
      const column = track.getBoundingClientRect();
      return {
        timeOffset: (stool.y + stool.height / 2 - column.y) / column.height,
        sameTime: Math.abs(stool.y + stool.height / 2 - urine.y - urine.height / 2),
        sideBySide: urine.left >= column.left && urine.right < stool.left && stool.right <= column.right,
      };
    });
    expect(placement.timeOffset).toBeCloseTo(9 / 24, 2);
    expect(placement.sameTime).toBeLessThanOrEqual(1);
    expect(placement.sideBySide).toBe(true);
  }
  await page.evaluate(() => { document.documentElement.style.removeProperty("font-size"); });
  const stoolRecords = details.getByRole("list", { name: "대변 기록" }).getByRole("button");
  await expect(stoolRecords).toHaveText([/09:00.*소변 \+ 대변/, /09:05.*대변/]);
  await stoolRecords.first().click();
  const stoolEditor = page.getByRole("dialog", { name: "기록 수정" });
  await expect(stoolEditor.getByLabel("발생 시각", { exact: true })).toHaveValue("2026-08-26T09:00");
  await stoolEditor.getByRole("button", { name: "닫기", exact: true }).click();
  await details.locator("summary").getByText("소변", { exact: true }).click();
  const urineRecords = details.getByRole("list", { name: "소변 기록" }).getByRole("button");
  await expect(urineRecords).toHaveText([/소변 \+ 대변.*09:00/, /소변.*10:00/]);
  await urineRecords.first().click();
  await expect(stoolEditor.getByLabel("발생 시각", { exact: true })).toHaveValue("2026-08-26T09:00");
  await stoolEditor.getByRole("button", { name: "닫기", exact: true }).click();
  expect((await date.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await assertNoHorizontalOverflow(page);
  expect(apiRequests).toEqual([]);
  await weekly.getByRole("button", { name: /08:00 ~ 10:00/ }).click();
  await expect(page.getByRole("heading", { name: "수면 기록 수정" })).toBeVisible();
  await page.getByRole("dialog", { name: "수면 기록 수정" }).getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  const marker = page.locator(".timeline-date-group .record-observation");
  await marker.locator(".record-summary").click();
  await expect(marker.locator(".record-expansion dd")).toContainText(["8월 27일 18:00", "어제 18:00"]);
  await assertNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "어둡게", exact: true }).click();
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  await page.getByRole("button", { name: "分析", exact: true }).click();
  await page.getByRole("button", { name: "7日", exact: true }).click();
  const japaneseDetails = page.getByRole("region", { name: "日付ごとの記録" });
  await expect(japaneseDetails.locator("summary").first()).toContainText("睡眠の合計 9時間0分");
  await japaneseDetails.locator("summary").getByText("睡眠", { exact: true }).click();
  await expect(japaneseDetails.getByText("8/28 21:00 ~ 8/29 06:00")).toBeVisible();
  await japaneseDetails.locator("summary").getByText("授乳", { exact: true }).click();
  await expect(japaneseDetails.locator(".pattern-feeding-columns span")).toHaveText(["授乳の開始時刻", "前回からの間隔"]);
  await expect(japaneseDetails.getByRole("button", { name: /授乳の開始時刻\s+02:10.*前回からの間隔\s+2時間30分/ })).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

for (const appearance of [
  { locale: "ko" as const, theme: "light" as const },
  { locale: "ja" as const, theme: "dark" as const },
]) {
  test(`hides deferred menus and opens version history offline in ${appearance.locale}/${appearance.theme}`, async ({ page, context }) => {
    const korean = appearance.locale === "ko";
    await configureDevice(page, appearance.locale, appearance.theme);
    await onboard(page, appearance.locale);
    const navigation = page.getByRole("navigation", { name: korean ? "주 메뉴" : "メインメニュー" });
    await navigation.getByRole("button", { name: korean ? "더보기" : "その他", exact: true }).click();

    const settings = page.locator(".settings-screen");
    await expect(settings).toBeVisible();
    await expect(settings.getByText(/AI에게 묻기|AIに聞く|병원에 보여주기|医療機関に見せる/)).toHaveCount(0);
    await expect(settings.locator('a[href="/ai-preview"]')).toHaveCount(0);
    await expect(settings.getByRole("button", { name: /병원 모드 열기|病院モードを開く/ })).toHaveCount(0);
    const footer = settings.locator(".version-footer");
    const modeLabel = korean ? "로컬 모드" : "ローカルモード";
    await expect(footer.getByText(`BebeStat ${version}`, { exact: true })).toBeVisible();
    await expect(footer.getByText(modeLabel, { exact: true })).toBeVisible();
    await expect(footer.locator("p")).toHaveText(korean ? "기록은 이 기기에 저장돼요." : "記録はこの端末に保存されます。");

    const historyLabel = korean ? "업데이트 내역" : "更新履歴";
    const versionButton = footer.getByRole("button", { name: `BebeStat ${version} ${modeLabel} ${historyLabel}`, exact: true });
    await context.setOffline(true);
    await versionButton.click();
    const history = page.getByRole("dialog", { name: historyLabel, exact: true });
    const versions = history.getByRole("heading", { level: 3 });
    await expect(versions.first()).toHaveText(`v${version}`);
    await expect(history.getByText(/하루와|ハルワ|HARUWA/)).toHaveCount(0);
    await expect(history.getByRole("heading", { name: "v0.3.13", exact: true })).toBeVisible();
    await expect(history.getByText(korean ? /파스텔 색상/ : /パステルカラー/)).toBeVisible();
    await versions.last().scrollIntoViewIfNeeded();
    const close = history.getByRole("button", { name: korean ? "닫기" : "閉じる", exact: true });
    await expect(close).toBeInViewport();
    await close.click();
    await expect(history).toHaveCount(0);
    await expect(versionButton).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(history).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(history).toHaveCount(0);
    await expect(versionButton).toBeFocused();
    await assertNoHorizontalOverflow(page);
  });

  test(`shows reviewed age-based play guides without mobile overflow in ${appearance.locale}/${appearance.theme}`, async ({ page }) => {
    const now = new Date("2026-12-02T08:00:00+09:00");
    await page.clock.setFixedTime(now);
    await configureDevice(page, appearance.locale, appearance.theme);
    await onboard(page, appearance.locale, tokyoDateInputValue(now.getTime()));

    const cardTitle = appearance.locale === "ko" ? "가까이서 얼굴을 보며 말 걸기" : "近くで顔を見せて話しかける";
    const pageTitle = appearance.locale === "ko" ? "성장·놀이" : "成長・あそび";
    const safetyTitle = appearance.locale === "ko" ? "안전하게 해요" : "安全のポイント";
    const menu = page.getByRole("navigation", { name: appearance.locale === "ko" ? "주 메뉴" : "メインメニュー" });
    await menu.getByRole("button", { name: appearance.locale === "ko" ? "더보기" : "その他", exact: true }).click();
    await page.getByRole("button", { name: appearance.locale === "ko" ? "성장·놀이 보기" : "成長・あそびを見る", exact: true }).click();
    await page.getByText(cardTitle, { exact: true }).click();
    await expect(page.getByRole("heading", { name: pageTitle, exact: true })).toBeVisible();
    await expect(page.locator(".development-guide[open] summary strong")).toHaveText(cardTitle);
    await expect(page.locator(".development-guide[open] .development-safety > strong")).toHaveText(safetyTitle);
    await expect(page.locator(".development-guide[open] .development-sources a").first()).toHaveAttribute("href", /^https:\/\//);
    await assertNoHorizontalOverflow(page);

    const nextStage = appearance.locale === "ko" ? "다음 시기" : "次の時期";
    await page.getByRole("button", { name: nextStage, exact: true }).click();
    await expect(page.locator(".development-stage-picker select")).toHaveValue("ONE_TO_THREE");
    await expect(page.locator(".development-guide[open]")).toHaveCount(0);
    await expect(page.locator(".prototype-root")).toHaveAttribute("data-theme", appearance.theme);
    await assertNoHorizontalOverflow(page);
  });
}

test("opens play guides collapsed from settings", async ({ page }) => {
  await configureDevice(page);
  await onboard(page, "ko", tokyoDateInputValue());

  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "성장·놀이 보기", exact: true }).click();

  await expect(page.getByRole("heading", { name: "성장·놀이", exact: true })).toBeVisible();
  await expect(page.locator(".development-guide[open]")).toHaveCount(0);
});

for (const appearance of [
  { locale: "ko" as const, theme: "light" as const },
  { locale: "ja" as const, theme: "dark" as const },
]) {
  test(`keeps sleep datetime fields inside the sheet in ${appearance.locale}/${appearance.theme}`, async ({ page }) => {
    await configureDevice(page, appearance.locale, appearance.theme);
    await onboard(page, appearance.locale);

    const sleepStart = appearance.locale === "ko" ? "수면 시작" : "睡眠開始";
    const timeline = appearance.locale === "ko" ? "타임라인" : "履歴";
    const edit = appearance.locale === "ko" ? "기록 수정" : "記録を編集";
    await page.getByRole("button", { name: sleepStart, exact: true }).click();
    await page.locator(".active-sleep-banner").click();
    await page.getByRole("button", { name: timeline, exact: true }).click();
    await page.locator(".record-sleep .record-summary").first().click();
    await page.getByRole("button", { name: edit, exact: true }).click();

    await assertNoHorizontalOverflow(page);
    await assertDateFieldsFit(page);
    await expect(page.locator(".prototype-root")).toHaveAttribute("data-theme", appearance.theme);
  });
}

test("records an editable supplement preset and a growth measurement from Home", async ({ page }) => {
  const stoolAt = new Date("2026-12-06T08:20:00+09:00");
  await page.clock.setFixedTime(stoolAt);
  await configureDevice(page);
  await onboard(page, "ko", "2026-08-28");
  const quick = page.locator(".quick-grid");
  await expect(quick.getByRole("button").last()).toHaveText("다른 기록");
  await quick.getByRole("button", { name: "대변", exact: true }).click();
  await expect(page.locator(".recent-section")).toContainText("대변");

  await page.clock.setFixedTime(new Date("2026-12-06T11:05:00+09:00"));
  await quick.getByRole("button", { name: "영양제", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: "기록하기" })).toBeDisabled();
  await sheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  await sheet.getByLabel("새 영양제 이름").fill("비타민 D");
  await sheet.getByRole("button", { name: "추가", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "비타민 D", exact: true })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByLabel("먹인 시각").fill("2026-12-06T08:20");
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(page.locator(".recent-section")).toContainText("비타민 D");

  await quick.getByRole("button", { name: "영양제", exact: true }).click();
  await sheet.getByRole("button", { name: "종류 관리", exact: true }).click();
  await sheet.getByRole("button", { name: "비타민 D · 수정", exact: true }).click();
  await sheet.getByLabel("영양제 이름", { exact: true }).fill("비타민 D 새 이름");
  await sheet.getByRole("button", { name: "저장", exact: true }).click();
  await sheet.getByRole("button", { name: "기록으로 돌아가기", exact: true }).click();
  await sheet.getByRole("button", { name: "비타민 D 새 이름", exact: true }).click();
  await sheet.getByLabel("먹인 시각").fill("2026-12-06T10:50");
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();

  await quick.getByRole("button", { name: "영양제", exact: true }).click();
  await sheet.getByRole("button", { name: "종류 관리", exact: true }).click();
  await sheet.getByRole("button", { name: "비타민 D 새 이름 · 삭제", exact: true }).click();
  await sheet.getByRole("button", { name: "종류 삭제", exact: true }).click();
  await sheet.getByRole("button", { name: "닫기", exact: true }).click();

  await quick.getByRole("button", { name: "키·몸무게", exact: true }).click();
  await sheet.getByLabel("키 (cm)", { exact: true }).fill("62.5");
  await expect(sheet.getByRole("button", { name: "기록하기" })).toBeEnabled();
  await sheet.getByLabel("몸무게 (kg)", { exact: true }).fill("6.85");
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(page.locator(".recent-section")).toContainText("62.5 cm · 6.85 kg");

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "7일", exact: true }).click();
  const day = page.locator('.pattern-column[data-date="2026-12-06"]');
  await expect(day.locator(".pattern-pill.paired")).toHaveCount(1);
  await expect(day.locator(".pattern-stool.paired")).toHaveCount(1);
  await expect(day.locator(".pattern-pill:not(.paired)")).toHaveCount(1);
  const geometry = await day.evaluate((column) => {
    const center = (selector: string) => {
      const box = column.querySelector(selector)!.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    };
    return { column: center(".pattern-track"), pill: center(".pattern-pill.paired"), stool: center(".pattern-stool.paired"), solo: center(".pattern-pill:not(.paired)") };
  });
  expect(geometry.solo.x).toBeCloseTo(geometry.column.x, 0);
  expect((geometry.pill.x + geometry.stool.x) / 2).toBeCloseTo(geometry.column.x, 0);
  expect(geometry.pill.y).toBeCloseTo(geometry.stool.y, 0);
  const category = page.locator("#pattern-detail .pattern-category").filter({ has: page.getByText("영양제", { exact: true }) });
  await category.locator("summary").click();
  await expect(category.getByRole("button", { name: /비타민 D\s+08:20/ })).toBeVisible();
  await expect(category.getByRole("button", { name: /비타민 D 새 이름\s+10:50/ })).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("uses three home columns and lets each solid food record be reopened from analysis", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await page.clock.setFixedTime(new Date("2026-12-07T15:00:00+09:00"));
  await configureDevice(page);
  await onboard(page, "ko", "2026-05-26");
  const home = page.locator(".screen-home");
  const quick = home.locator(".quick-grid");
  await expect(home.locator(".summary-section")).toHaveCount(0);
  await expect(quick.getByRole("button")).toHaveText([
    "모유 수유 시작", "젖병 수유", "이유식・간식", "수면 시작", "소변", "대변", "영양제", "키·몸무게", "다른 기록",
  ]);
  await expect.poll(() => quick.evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length)).toBe(3);

  const openFood = () => quick.getByRole("button", { name: "이유식・간식", exact: true }).click();
  await openFood();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  await sheet.getByLabel("새 이유식・간식 이름").fill("쌀미음");
  await sheet.getByRole("button", { name: "추가", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "쌀미음", exact: true })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByLabel("먹인 시각").fill("2026-12-07T12:00");
  await sheet.getByLabel("메모", { exact: true }).fill("세 숟가락");
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await openFood();
  await sheet.getByRole("button", { name: "쌀미음", exact: true }).click();
  await sheet.getByLabel("먹인 시각").fill("2026-12-07T12:00");
  await sheet.getByLabel("메모", { exact: true }).fill("한 숟가락");
  await sheet.getByRole("button", { name: "기록하기", exact: true }).click();

  await page.getByRole("button", { name: "분석", exact: true }).click();
  await page.getByRole("button", { name: "오늘", exact: true }).click();
  await expect(page.locator(".flow-row > strong").getByText("이유식・간식", { exact: true })).toBeVisible();
  await page.locator(".flow-solid-food-records summary").click();
  const flow = page.getByRole("list", { name: "이유식・간식 기록" });
  await expect(flow.getByRole("button")).toHaveCount(2);
  await flow.getByRole("button", { name: /세 숟가락/ }).click();
  await expect(sheet.getByLabel("메모")).toHaveValue("세 숟가락");
  await sheet.getByLabel("메모").fill("");
  await sheet.getByRole("button", { name: "수정 저장", exact: true }).click();
  await expect(flow.getByRole("button", { name: /세 숟가락/ })).toHaveCount(0);

  await page.getByRole("button", { name: "7일", exact: true }).click();
  const todayColumn = page.locator('.pattern-column[data-date="2026-12-07"]');
  await expect(todayColumn.locator(".pattern-solid-food")).toHaveCount(2);
  await expect(todayColumn.locator("svg.pattern-solid-food").first()).toHaveCSS("color", "rgb(133, 89, 38)");
  const weekly = page.getByRole("region", { name: "날짜별 기록", exact: true });
  await weekly.locator("summary").getByText("이유식・간식", { exact: true }).click();
  const foodRecords = weekly.getByRole("list", { name: "이유식・간식 기록" });
  await expect(foodRecords.getByRole("button")).toHaveCount(2);
  await expect(foodRecords.getByText("한 숟가락", { exact: true })).toBeVisible();

  await page.clock.setFixedTime(new Date("2026-12-07T12:05:00+09:00"));
  await page.getByRole("button", { name: "최근 24시간", exact: true }).click();
  await expect(page.locator(".flow-axis-track span").last()).toHaveText("12:05");
  const spoon = page.locator(".solid-food-point").last();
  await expect(spoon.locator("svg")).toBeVisible();
  await spoon.click();
  const nearby = page.getByRole("region", { name: "이유식・간식 기록을 선택하세요", exact: true });
  await expect(nearby.getByRole("listitem")).toHaveCount(2);
  await expect(nearby.getByRole("button", { name: /12:00:00.*쌀미음/ })).toHaveCount(2);
  await nearby.getByRole("button", { name: /쌀미음.*\(2\)/ }).click();
  await expect(sheet.getByLabel("먹인 시각")).toHaveValue("2026-12-07T12:00");
  await sheet.getByRole("button", { name: "닫기", exact: true }).click();
  await page.locator(".flow-solid-food-records summary").click();
  await expect(flow.getByRole("button")).toHaveCount(2);
  await assertNoHorizontalOverflow(page);
});

test("edits baby profile, adapts bottle presets with steppers, hints last breast side, and filters solid food and supplements", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-22T15:30:00+09:00"));
  await configureDevice(page);
  await onboard(page);

  // 1. Edit baby profile from Settings
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.locator(".baby-edit-button").click();
  const editBabyDialog = page.getByRole("dialog", { name: "아이 프로필 수정" });
  await expect(editBabyDialog).toBeVisible();
  await editBabyDialog.getByLabel("표시 이름").fill("하윤");
  await editBabyDialog.getByLabel("출생일 · 필수").fill("2026-06-15");
  await editBabyDialog.getByLabel("출생 시각 · 선택").fill("09:15");
  await editBabyDialog.getByRole("button", { name: "수정 내용 저장", exact: true }).click();
  await expect(editBabyDialog).toHaveCount(0);
  await expect(page.locator(".baby-setting-main strong")).toHaveText("하윤");
  await assertNoHorizontalOverflow(page);

  // 2. Record bottle 160ml via stepper, then verify dynamic presets include 160ml
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(page.locator(".baby-picker select option:checked")).toHaveText("하윤");
  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  const bottleDialog = page.getByRole("dialog", { name: "젖병 수유" });
  await bottleDialog.getByRole("button", { name: "분유", exact: true }).click();
  await expect(bottleDialog.getByRole("button", { name: "10ml 줄이기", exact: true })).toBeDisabled();
  await bottleDialog.locator(".amount-chips button", { hasText: "120ml" }).click();
  for (let i = 0; i < 4; i += 1) {
    await bottleDialog.getByRole("button", { name: "10ml 늘리기", exact: true }).click();
  }
  await expect(bottleDialog.getByLabel("먹은 양", { exact: true })).toHaveValue("160");
  await bottleDialog.getByRole("button", { name: "젖병 수유 기록하기", exact: true }).click();
  await expect(bottleDialog).toHaveCount(0);

  await page.getByRole("button", { name: "젖병 수유", exact: true }).click();
  await expect(bottleDialog.locator(".amount-chips button")).toHaveText(["40ml", "80ml", "100ml", "160ml"]);
  await expect(bottleDialog.locator(".bottle-dynamic-hint")).toBeVisible();
  await bottleDialog.getByRole("button", { name: "닫기", exact: true }).click();

  // 3. Complete a right-side breastfeeding, then verify last-side hint recommends LEFT
  await page.getByRole("button", { name: "모유 수유 시작", exact: true }).click();
  await page.getByRole("button", { name: "오른쪽 오른쪽부터", exact: true }).click();
  await page.clock.setFixedTime(new Date("2026-12-22T15:35:00+09:00"));
  await page.getByRole("button", { name: "수유 끝내기", exact: true }).click();
  await page.getByRole("button", { name: "모유 수유 시작", exact: true }).click();
  const breastDialog = page.getByRole("dialog", { name: "어느 쪽부터 시작할까요?" });
  await expect(breastDialog.locator(".last-side-hint")).toContainText("오른쪽 종료");
  await expect(breastDialog.locator(".side-start-grid button.recommended")).toContainText("다음 차례");
  await breastDialog.getByRole("button", { name: "닫기", exact: true }).click();

  // 4. Record solid food & supplement, then verify dedicated Timeline filters without overflow
  const quick = page.locator(".quick-grid");
  await quick.getByRole("button", { name: "이유식・간식", exact: true }).click();
  const extraSheet = page.locator(".extra-record-sheet");
  await extraSheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  await extraSheet.getByLabel("새 이유식・간식 이름").fill("단호박 퓌레");
  await extraSheet.getByRole("button", { name: "추가", exact: true }).click();
  await extraSheet.getByRole("button", { name: "단호박 퓌레", exact: true }).click();
  await extraSheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(extraSheet).toHaveCount(0);

  await quick.getByRole("button", { name: "영양제", exact: true }).click();
  await extraSheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  await extraSheet.getByLabel("새 영양제 이름").fill("비타민 D");
  await extraSheet.getByRole("button", { name: "추가", exact: true }).click();
  await extraSheet.getByRole("button", { name: "비타민 D", exact: true }).click();
  await extraSheet.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect(extraSheet).toHaveCount(0);

  await page.getByRole("button", { name: "타임라인", exact: true }).click();
  await page.locator(".filter-row").getByRole("button", { name: "이유식・간식", exact: true }).click();
  await expect(page.locator(".timeline-date-group .record-row")).toHaveCount(1);
  await expect(page.locator(".timeline-date-group .record-solid-food")).toContainText("단호박 퓌레");
  await page.locator(".filter-row").getByRole("button", { name: "영양제", exact: true }).click();
  await expect(page.locator(".timeline-date-group .record-row")).toHaveCount(1);
  await expect(page.locator(".timeline-date-group .record-supplement")).toContainText("비타민 D");
  await assertNoHorizontalOverflow(page);
});
