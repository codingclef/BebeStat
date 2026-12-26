import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/otp", (route) => route.fulfill({ json: { ok: true } }));
});

async function openCodeStep(page: Page) {
  const email = page.getByRole("textbox", { name: "이메일" });
  const requestCode = page.getByRole("button", { name: "인증번호 받기" });
  await expect(email).toBeInViewport({ ratio: 1 });
  await email.fill("parent@example.com");
  await requestCode.scrollIntoViewIfNeeded();
  await expect(requestCode).toBeInViewport({ ratio: 1 });
  await requestCode.click();
  await expect(page.getByRole("heading", { name: "메일을 확인해주세요" })).toBeInViewport();
}

async function expectCenteredFrame(page: Page) {
  const offset = await page.locator(".app-frame").evaluate((frame) => {
    const { left, right } = frame.getBoundingClientRect();
    return Math.abs(left - (window.innerWidth - right));
  });
  expect(offset).toBeLessThanOrEqual(1);
}

test("keeps both login steps accessible on mobile", async ({ page }) => {
  await page.goto("/");
  await openCodeStep(page);

  const code = page.getByRole("textbox", { name: "인증번호" });
  await code.scrollIntoViewIfNeeded();
  await expect(code).toBeInViewport({ ratio: 1 });
  await code.fill("123456");
  const submit = page.getByRole("button", { name: "로그인하기" });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "이메일 변경" }).click();
  await expect(page.getByRole("textbox", { name: "이메일" })).toHaveValue("parent@example.com");
});

test("centers both desktop login steps and keeps the footer reachable", async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 1172 });
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "이메일" })).toBeInViewport({ ratio: 1 });
  await expectCenteredFrame(page);
  await openCodeStep(page);
  await expectCenteredFrame(page);

  const about = page.getByRole("link", { name: "BebeStat 소개 보기" });
  const backup = page.getByRole("link", { name: "이 기기 기록 백업" });
  await expect(about).toBeInViewport({ ratio: 1 });
  await expect(about).toHaveAttribute("href", "/about");
  await expect(backup).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 1440, height: 560 });
  await expectCenteredFrame(page);
  const screen = page.locator(".auth-screen");
  await screen.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(about).toBeInViewport({ ratio: 1 });
  await expect(backup).toBeInViewport({ ratio: 1 });
});
