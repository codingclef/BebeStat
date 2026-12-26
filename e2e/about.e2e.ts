import { expect, test, type Page } from "@playwright/test";

const demo = "#record";

async function openAbout(page: Page) {
  const appRequests: string[] = [];
  const errors: string[] = [];
  const downloads: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  const origin = new URL(test.info().project.use.baseURL!).origin;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/") || url.origin !== origin || request.method() !== "GET") {
      appRequests.push(request.url());
    }
  });
  await page.goto("/about");
  return { appRequests, errors, downloads };
}

test("Home, Analysis, Growth Curve, Outfit, and Architecture notes stay local in both languages", async ({ page }) => {
  const { appRequests, errors, downloads } = await openAbout(page);
  const clientData = () => page.evaluate(async () => ({
    local: Object.entries(localStorage), session: Object.entries(sessionStorage),
    databases: typeof indexedDB.databases === "function" ? await indexedDB.databases() : [],
  }));
  const before = await clientData();
  await expect(page.locator("html")).toHaveAttribute("lang", "ko-KR");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("가족이 함께 기록해요.");
  await expect(page.locator("head meta[name=keywords]")).toHaveAttribute("content", /WHO 성장 곡선/);

  // 3-tab keyboard navigation (Home -> Analysis -> Growth -> Home)
  await page.getByRole("link", { name: "홈 체험하기" }).click();
  await expect(page).toHaveURL(/#record$/);
  const home = page.getByRole("tab", { name: "홈", exact: true });
  const analysis = page.getByRole("tab", { name: "주간 분석", exact: true });
  const growth = page.getByRole("tab", { name: "성장 곡선", exact: true });
  await expect(home).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("마지막 기상", { exact: false })).toContainText("06:45");
  await expect(page.getByText("1시간 35분째 깨어 있어요")).toBeVisible();

  await home.focus();
  await page.keyboard.press("ArrowRight");
  await expect(analysis).toBeFocused();
  await expect(analysis).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(growth).toBeFocused();
  await expect(growth).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(home).toBeFocused();
  await expect(home).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(growth).toBeFocused();
  await expect(growth).toHaveAttribute("aria-selected", "true");

  // WHO Growth Curve tab interactions + touch target check
  await expect(page.getByText("7.45 kg")).toBeVisible();
  const month2 = page.getByRole("button", { name: "2개월", exact: true });
  const month2Box = await month2.boundingBox();
  expect(month2Box!.height).toBeGreaterThanOrEqual(44);
  expect(month2Box!.width).toBeGreaterThanOrEqual(44);
  await month2.click();
  await expect(page.getByText("5.48 kg")).toBeVisible();
  await page.getByRole("button", { name: "키 (cm)", exact: true }).click();
  await expect(page.getByText("58.2 cm")).toBeVisible();
  await page.getByRole("button", { name: "여아 기준", exact: true }).click();
  await expect(page.getByText("WHO 3–97%: 53.2–60.9cm (중앙값 57.1cm)")).toBeVisible();

  // Analysis link & date selector
  await page.getByRole("link", { name: "주간 분석 보기" }).click();
  await expect(page).toHaveURL(/#analysis$/);
  await expect(analysis).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "+ 07:10 분유 80mL" })).toBeHidden();
  const date = page.getByRole("combobox", { name: "날짜 선택" });
  await date.selectOption({ label: "12/1 (화)" });
  await page.locator('[data-breakdown="supplement"] > summary').click();
  await expect(page.locator('[data-breakdown="supplement"]').getByText("09:20", { exact: true })).toBeVisible();

  // Home quick-add (bottle, urine, nap) + dynamic wake/duration + reset
  await home.click();
  await expect(page.getByText("09:10", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "+ 07:10 분유 80mL" }).click();
  await expect(page.getByText("10:10", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "07:10 분유 추가됨" })).toBeDisabled();
  const addedBottle = page.locator(demo + ' details[data-record-id="bottle"]');
  await expect(addedBottle.locator("summary")).toBeFocused();
  await expect(addedBottle).toHaveAttribute("open", "");
  await expect(addedBottle.locator("dl").getByText("아빠", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "+ 07:35 소변 기저귀" }).click();
  const addedUrine = page.locator(demo + ' details[data-record-id="urine"]');
  await expect(addedUrine).toHaveAttribute("open", "");
  await expect(addedUrine).toContainText("소변");

  await page.getByRole("button", { name: "+ 07:50 낮잠 20분" }).click();
  const addedNap = page.locator(demo + ' details[data-record-id="nap"]');
  await expect(addedNap).toHaveAttribute("open", "");
  await expect(addedNap).toContainText("20분");
  await expect(page.getByText("마지막 기상", { exact: false })).toContainText("08:10");
  await expect(page.getByText("10분째 깨어 있어요")).toBeVisible();

  // Verify bottle + nap synced to 12/6 Analysis
  await analysis.click();
  await expect(date).toHaveValue("1");
  const sample = page.getByRole("img", { name: /^12\/6/ });
  await expect(sample).toHaveAccessibleName(/수유 시작 02:35, 06:10, 07:10.*대변 06:55/);
  await expect(sample).toHaveAccessibleName(/07:50–08:10/);

  // Switch to Japanese and verify native copy & preserved state
  await page.getByRole("button", { name: "日本語" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja-JP");
  await expect(page).toHaveTitle("BebeStat · ふたりで見守る赤ちゃんの一日");
  await expect(page.getByRole("tab", { name: "週間分析" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("combobox", { name: "日付を選択" }).locator("option:checked")).toHaveText("12/1 (火)");
  await expect(page.locator('[data-breakdown="supplement"]').getByText("09:20", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "ホーム" }).click();
  await expect(page.getByText("起きてから10分")).toBeVisible();
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(page.getByText("起きてから1時間35分")).toBeVisible();
  await expect(page.getByRole("button", { name: "+ 07:10 ミルク 80mL" })).toBeEnabled();

  // Engineering notes accordion & Outfit demo in Japanese
  await page.getByText("同期のガードレールと競合対策", { exact: true }).click();
  await expect(page.getByText("last-edit-wins", { exact: false })).toBeVisible();
  const temperature = page.locator("#outfit-temperature");
  await page.getByRole("button", { name: "おでかけ", exact: true }).click();
  await page.getByRole("button", { name: "1度下げる" }).click();
  await expect(temperature).toHaveText("12°C");
  await expect(page.getByText("防寒ケープ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ねんね", exact: true }).click();
  await expect(temperature).toHaveText("21°C");

  // Private Beta CTA links
  await expect(page.getByRole("link", { name: "GitHubを見る ↗" })).toHaveAttribute("href", "https://github.com/codingclef/BebeStat");

  expect(await clientData()).toEqual(before);
  expect(appRequests).toEqual([]);
  expect(errors).toEqual([]);
  expect(downloads).toEqual([]);

  // Reload resets transient demo state and preserves hash tab
  await page.reload();
  await expect(page.getByRole("tab", { name: "주간 분석" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("combobox", { name: "날짜 선택" })).toHaveValue("6");
  await page.getByRole("tab", { name: "홈" }).click();
  await expect(page.getByText("09:10", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "+ 07:10 분유 80mL" })).toBeEnabled();
  await expect(temperature).toHaveText("22°C");
});

test("the 7-day sample keeps equal timestamps, logical overnight sleeps and narrow hit areas", async ({ page }) => {
  await openAbout(page);
  await page.getByRole("link", { name: "주간 분석 보기" }).click();
  await expect(page.getByRole("tabpanel", { name: "주간 분석" })).toBeVisible();
  const pair = page.locator('[data-date="12/1"] [data-points="09:20"]');
  await expect(pair.locator("i.pattern-stool")).toBeVisible();
  await expect(pair.locator("i.supplement-glyph")).toBeVisible();
  const [stool, pill] = await Promise.all([
    pair.locator('[data-point="stool"]').boundingBox(), pair.locator('[data-point="supplement"]').boundingBox(),
  ]);
  expect(stool).not.toBeNull();
  expect(pill).not.toBeNull();
  if (!stool || !pill) throw new Error("Missing paired marker geometry");
  expect(Math.abs((stool.y + stool.height / 2) - (pill.y + pill.height / 2))).toBeLessThan(0.5);
  expect(stool.x + stool.width).toBeLessThanOrEqual(pill.x + 0.5);
  const tracks = await pair.evaluate((point) => {
    const track = point.parentElement!.getBoundingClientRect();
    const [stool, pill] = [...point.children].map((mark) => mark.getBoundingClientRect());
    return { inside: stool.left >= track.left && pill.right <= track.right, y: (stool.y + stool.height / 2 - track.y) / track.height };
  });
  expect(tracks.inside).toBe(true);
  expect(tracks.y).toBeCloseTo((9 * 60 + 20) / 1440, 2);
  await expect(page.locator('[data-date] svg.pattern-solid-food')).toHaveCount(2);
  const pointQuality = await page.locator("[data-date]").evaluateAll((days) => days.flatMap((day) => {
    const bounds = [...day.querySelectorAll("[data-point]")].map((point) => ({
      kind: point.getAttribute("data-point"), box: point.getBoundingClientRect(),
    }));
    const sleep = [...day.querySelectorAll("[data-sleep]")].map((bar) => bar.getBoundingClientRect());
    const issues: string[] = [];
    for (const [index, { kind, box }] of bounds.entries()) {
      if (bounds.slice(index + 1).some(({ box: other }) =>
        box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top,
      )) issues.push("overlapping points: " + day.getAttribute("data-date"));
      const center = box.top + box.height / 2;
      if (kind === "solidFood" && sleep.some((bar) => center > bar.top && center < bar.bottom)) {
        issues.push("sample solids during sleep: " + day.getAttribute("data-date"));
      }
    }
    return issues;
  }));
  expect(pointQuality).toEqual([]);
  await expect(page.locator('[data-date="12/6"] [data-point="stool"]')).toBeVisible();

  const endingDay = page.locator('[data-date="12/6"]');
  const prevBand = page.locator('[data-date="12/5"] [data-sleep="night6"]');
  const afterBand = endingDay.locator('[data-sleep="night6"]');
  await expect(prevBand).toHaveAttribute("data-edge", "end");
  await expect(afterBand).toHaveAttribute("data-edge", "start");
  const geometry = await afterBand.evaluate((bar) => {
    const track = bar.parentElement!;
    const feed = track.querySelector('[data-feed="02:35"]')!;
    const bounds = bar.getBoundingClientRect();
    const marker = feed.getBoundingClientRect();
    return {
      startsAtTop: Math.abs(bounds.top - track.getBoundingClientRect().top) <= 1,
      within: marker.top > bounds.top && marker.bottom < bounds.bottom,
      above: Number(getComputedStyle(feed).zIndex) > Number(getComputedStyle(bar).zIndex),
    };
  });
  expect(geometry).toEqual({ startsAtTop: true, within: true, above: true });
  expect(await prevBand.evaluate((bar) => Math.abs(bar.getBoundingClientRect().bottom - bar.parentElement!.getBoundingClientRect().bottom))).toBeLessThanOrEqual(1);
  await page.locator('[data-breakdown="sleep"] > summary').click();
  await expect(page.locator('[data-breakdown="sleep"] li').filter({ hasText: "12/5 20:15–12/6 05:45" })).toHaveCount(1);
  await expect(page.locator('[data-breakdown="sleep"] > summary')).toContainText("2건");
  const date = page.getByRole("combobox", { name: "날짜 선택" });
  const dateBox = await date.boundingBox();
  expect(dateBox!.height).toBeGreaterThanOrEqual(44);
  expect(dateBox!.width).toBeGreaterThanOrEqual(44);
  await date.selectOption({ label: "12/5 (토)" });
  await page.locator('[data-breakdown="sleep"] > summary').click();
  await expect(page.locator('[data-breakdown="sleep"] li').filter({ hasText: "12/5 20:15–12/6 05:45" })).toHaveCount(0);
  await expect(page.locator('[data-breakdown="sleep"] p').filter({ hasText: "12/5 20:15–12/6 05:45" })).toBeVisible();
  await page.getByRole("tab", { name: "홈", exact: true }).click();
  await page.getByRole("button", { name: "+ 07:10 분유 80mL" }).click();
  await page.getByRole("tab", { name: "주간 분석", exact: true }).click();
  const visibleFeed = await endingDay.locator('[data-feed="07:10"]').evaluate((feed) => {
    const box = feed.getBoundingClientRect();
    const near = feed.parentElement!.querySelector('[data-point="stool"]')!.getBoundingClientRect();
    return near.left - box.left;
  });
  expect(visibleFeed).toBeGreaterThan(4);

  // Verify zero horizontal overflow across all 3 tabs
  await page.getByRole("tab", { name: "성장 곡선", exact: true }).click();
  const fitsGrowth = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fitsGrowth).toBe(true);
  await page.getByRole("tab", { name: "주간 분석", exact: true }).click();
  const fitsAnalysis = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fitsAnalysis).toBe(true);
});
