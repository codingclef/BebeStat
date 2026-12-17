import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "America/Los_Angeles" });

const choiceName = "비타민 D";
const setTime = (page: Page, hm: string, day = 17) => page.clock.setFixedTime(new Date(`2026-12-${day}T${hm}:00+09:00`));
const action = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function openRecord(page: Page) {
  await page.locator(".quick-grid").getByRole("button", { name: "영양제", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  return sheet;
}

test("shows only the current child's selected supplement time for Tokyo today without blocking a second entry", async ({ page }) => {
  await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("bebestat-locale", "ko"));
  await setTime(page, "09:15");
  await page.goto("/");
  await page.getByLabel("표시 이름", { exact: true }).fill("테스트 아이 A");
  await page.getByLabel("출생일 · 필수", { exact: true }).fill("2020-01-01");
  await action(page, "기록 시작하기").click();
  await expect(page.locator(".screen-home")).toBeVisible();

  const sheet = await openRecord(page);
  const select = () => sheet.getByRole("button", { name: choiceName, exact: true });
  const note = sheet.getByRole("status");
  const save = sheet.getByRole("button", { name: "기록하기", exact: true });

  await expect(note).toBeEmpty();
  await sheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  await sheet.getByLabel("새 영양제 이름").fill(choiceName);
  await sheet.getByRole("button", { name: "추가", exact: true }).click();
  await expect(select()).toHaveAttribute("aria-pressed", "true");
  await expect(note).toBeEmpty();
  await save.click();
  await expect(sheet).toBeHidden();

  await setTime(page, "09:30");
  await openRecord(page);
  await expect(note).toBeEmpty();
  await select().click();
  await expect(note).toHaveText("오늘 마지막 기록 09:15");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(sheet).toBeHidden();

  await setTime(page, "09:40");
  await openRecord(page);
  await select().click();
  await expect(note).toHaveText("오늘 마지막 기록 09:30");
  await sheet.getByRole("button", { name: "닫기", exact: true }).click();

  const edit = async (time: string) => {
    await action(page, "타임라인").click();
    const row = page.locator(".timeline-screen .record-row").filter({ hasText: time }).filter({ hasText: choiceName });
    await row.locator(".record-summary").click();
    await row.getByRole("button", { name: "기록 수정", exact: true }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(/오늘 마지막 기록/)).toHaveCount(0);
  };
  await edit("09:30");
  await sheet.getByLabel("먹인 시각", { exact: true }).fill("2026-12-17T09:25");
  await sheet.getByRole("button", { name: "수정 저장", exact: true }).click();
  await expect(sheet).toBeHidden();

  await action(page, "홈").click();
  await openRecord(page);
  await select().click();
  await expect(note).toHaveText("오늘 마지막 기록 09:25");
  await sheet.getByRole("button", { name: "닫기", exact: true }).click();

  await edit("09:25");
  await sheet.getByRole("button", { name: "기록 삭제", exact: true }).click();
  await sheet.getByRole("button", { name: "삭제하기", exact: true }).click();
  await expect(sheet).toBeHidden();
  await action(page, "홈").click();
  await openRecord(page);
  await select().click();
  await expect(note).toHaveText("오늘 마지막 기록 09:15");
  await setTime(page, "00:00", 18);
  await expect(note).toBeEmpty();
  await expect(save).toBeEnabled();
  await sheet.getByRole("button", { name: "닫기", exact: true }).click();

  await setTime(page, "09:40", 17);
  await action(page, "더보기").click();
  await action(page, "아이 추가").click();
  await sheet.getByLabel("표시 이름", { exact: true }).fill("테스트 아이 B");
  await sheet.getByLabel("출생일 · 필수", { exact: true }).fill("2020-01-01");
  await sheet.getByRole("button", { name: "아이 추가하기", exact: true }).click();
  await expect(sheet).toBeHidden();
  await page.locator(".baby-setting-main").filter({ hasText: "테스트 아이 B" }).click();
  await action(page, "홈").click();
  await expect(page.locator(".screen-home")).toContainText("테스트 아이 B");
  await openRecord(page);
  await sheet.getByRole("button", { name: "+ 종류 추가", exact: true }).click();
  await sheet.getByLabel("새 영양제 이름").fill(choiceName);
  await sheet.getByRole("button", { name: "추가", exact: true }).click();
  await expect(select()).toHaveAttribute("aria-pressed", "true");
  await expect(note).toBeEmpty();
  await expect(save).toBeEnabled();
});
