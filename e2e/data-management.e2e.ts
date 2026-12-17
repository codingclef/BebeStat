import { expect, test } from "@playwright/test";

test("groups data settings and keeps device export as the only action on a populated local profile", async ({ page }) => {
  await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("bebestat-locale", "ko"));
  await page.goto("/");
  await page.getByLabel("표시 이름", { exact: true }).fill("테스트 아이");
  await page.getByLabel("출생일 · 필수", { exact: true }).fill("2020-01-01");
  await page.getByRole("button", { name: "기록 시작하기", exact: true }).click();
  await expect(page.locator(".screen-home")).toBeVisible();

  await page.getByRole("button", { name: "더보기", exact: true }).click();
  const data = page.getByRole("region", { name: "데이터 관리" });
  await expect(data).toBeVisible();
  await expect(page.locator(".data-management-setting + .development-entry-setting")).toBeVisible();
  const exportLink = data.getByRole("link", { name: /이 기기 백업/ });
  await expect(exportLink).toHaveAttribute("href", "/rescue");
  await expect(data.getByText("새 가족에 복원", { exact: true })).toBeVisible();
  await expect(data.getByText("기록이 없는 새 가족의 시작 화면에서 복원", { exact: true })).toBeVisible();
  await expect(data.getByRole("link")).toHaveCount(1);
  await expect(data.getByRole("button")).toHaveCount(0);

  await exportLink.focus();
  await expect(exportLink).toBeFocused();
  await exportLink.press("Enter");
  await expect(page).toHaveURL(/\/rescue$/);
  await expect(page.getByRole("heading", { name: "파일에 저장하기" })).toBeVisible();
  await expect(page.getByRole("button", { name: "암호화 백업 파일 만들기" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "백업 파일 저장·공유" })).toBeDisabled();
  await expect(page.getByText("기존 백업에서 복원", { exact: true })).toHaveCount(0);
});
