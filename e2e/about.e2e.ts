import { expect, test } from "@playwright/test";

test("visitors can try outfits and records in both languages", async ({ page }) => {
  const appRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/") || url.origin !== "http://127.0.0.1:3000") {
      appRequests.push(request.url());
    }
  });

  await page.goto("/about");
  await expect(page.locator("html")).toHaveAttribute("lang", "ko-KR");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("오늘 뭐 입힐까?");
  await page.getByRole("link", { name: "옷차림 추천 체험하기" }).click();
  await expect(page).toHaveURL(/#outfit$/);

  const temperature = page.locator("#outfit-temperature");
  await expect(temperature).toHaveText("22°C");
  await page.getByRole("button", { name: "외출", exact: true }).click();
  await page.getByRole("button", { name: "1도 낮추기" }).click();
  await expect(temperature).toHaveText("12°C");
  await expect(page.getByText("방한 케이프", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "日本語" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja-JP");
  await expect(page).toHaveTitle("BebeStat · ふたりで見守る赤ちゃんの一日");
  await expect(page.getByRole("button", { name: "おでかけ", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(temperature).toHaveText("12°C");
  await expect(page.getByText("防寒ケープ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ねんね", exact: true }).click();
  await expect(temperature).toHaveText("21°C");

  await page.getByRole("button", { name: "7日間" }).click();
  const sampleDay = page.getByRole("img", { name: /^12\/6/ });
  await expect(sampleDay).toHaveAccessibleName(/00:00–05:45, 06:20–06:45.*授乳開始 06:10.*うんち 06:55/);
  await expect(page.getByRole("img", { name: /^12\/1.*サプリメント.*09:20/ })).toBeVisible();
  const datePicker = page.getByRole("combobox", { name: "日付を選択" });
  await datePicker.selectOption({ label: "12/1 (火)" });

  await page.getByRole("button", { name: "07:10 ミルク80mLを記録する" }).click();
  await expect(page.getByText("10:10", { exact: true })).toBeVisible();
  const addedRecord = page.locator('#record details[data-kind="feed"]').first();
  const addedSummary = addedRecord.locator("summary");
  await expect(addedSummary).toBeFocused();
  await expect(addedRecord).toHaveAttribute("open", "");
  await expect(addedRecord.getByText("パパ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "7日間" }).click();
  await expect(sampleDay).toHaveAccessibleName(/授乳開始 06:10, 07:10/);
  await expect(datePicker.locator("option:checked")).toHaveText("12/1 (火)");
  await page.locator("#record summary").filter({ hasText: "サプリメント · 体験用" }).click();
  await expect(page.getByText("09:20", { exact: true })).toBeVisible();

  await page.getByText("授乳・おむつ・睡眠を記録する", { exact: true }).click();
  await expect(page.getByText("ホームの「母乳」から", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "한국어" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ko-KR");
  await expect(page.getByRole("button", { name: "7일", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "날짜 선택" }).locator("option:checked")).toHaveText("12/1 (화)");
  await expect(page.getByText("09:20", { exact: true })).toBeVisible();
  await expect(page.getByText("홈의 ‘모유 수유 시작’으로", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "오늘", exact: true }).click();
  await expect(addedSummary).toContainText("07:10");
  await expect(addedRecord.getByText("아빠", { exact: true })).toBeVisible();
  await addedSummary.click();
  await expect(addedRecord.getByText("아빠", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "외출", exact: true }).click();
  await expect(temperature).toHaveText("12°C");

  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
  expect(appRequests).toEqual([]);

  await page.reload();
  await expect(page.getByRole("button", { name: "07:10 분유 80mL 기록하기" })).toBeVisible();
  await expect(temperature).toHaveText("22°C");
});
