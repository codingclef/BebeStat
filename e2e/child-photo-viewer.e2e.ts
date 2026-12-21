import { expect, test, type Page } from "@playwright/test";

// Minimal valid 2x2 PNG image (base64) for deterministic file upload without external fixtures.
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC";

async function onboard(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("bebestat-locale", "ko");
    localStorage.setItem("bebestat-theme", "light");
  });
  await page.clock.setFixedTime(new Date("2026-12-21T09:00:00+09:00"));
  await page.goto("/");
  await page.getByLabel("표시 이름").fill("하민");
  await page.getByLabel("출생일 · 필수").fill("2026-12-09");
  await page.getByRole("button", { name: "기록 시작하기", exact: true }).click();
  await expect(page.locator(".screen-home")).toBeVisible();
}

async function uploadChildPhoto(page: Page, buttonLabel: string) {
  const trigger = page.getByRole("button", { name: buttonLabel, exact: true });
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeEnabled();
  const [fileChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    trigger.click(),
  ]);
  await fileChooser.setFiles({
    name: "sample-baby.png",
    mimeType: "image/png",
    buffer: Buffer.from(SAMPLE_PNG_BASE64, "base64"),
  });
  const saveButton = page.locator("dialog.child-photo-sheet button.entry-submit");
  await expect(saveButton).toBeEnabled();
  await saveButton.click();
  await expect(page.locator("dialog.child-photo-sheet")).toHaveCount(0);
}

test("opens large child profile photo modal from home header and closes cleanly", async ({ page }) => {
  await onboard(page);

  // Without a registered photo, the photo button is not rendered.
  await expect(page.locator(".baby-picker-photo-button")).toHaveCount(0);

  // Register a second baby to verify baby selector works independently of the photo button.
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "아이 추가", exact: true }).click();
  await page.getByLabel("표시 이름").fill("서윤");
  await page.getByLabel("출생일 · 필수").fill("2026-12-15");
  await page.getByRole("button", { name: "아이 추가하기", exact: true }).click();

  // Switch back to 하민 and upload a profile photo.
  await page.locator(".baby-setting-main", { hasText: "하민" }).click();
  await uploadChildPhoto(page, "사진 설정");

  // Return to Home and verify photo button layout, touch target, and no horizontal overflow.
  await page.getByRole("button", { name: "홈", exact: true }).click();
  const photoButton = page.getByRole("button", { name: "하민 프로필 사진 크게 보기", exact: true });
  await expect(photoButton).toBeVisible();

  await expect.poll(async () => Math.round((await photoButton.boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => Math.round((await photoButton.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(44);
  const overflowHome = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflowHome).toBe(false);

  // Baby selector still works independently without opening the modal, and pointer tap does not show a focus box.
  const picker = page.getByLabel("아이 선택");
  await picker.click();
  await expect(picker).toHaveAttribute("data-pointer-focus", "true");
  expect(await picker.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
  await picker.selectOption({ label: "서윤" });
  await expect(page.locator("dialog.child-photo-viewer")).toHaveCount(0);
  await expect(page.locator(".baby-picker-photo-button")).toHaveCount(0);

  await picker.selectOption({ label: "하민" });
  await expect(photoButton).toBeVisible();

  // Open the large profile photo modal.
  await photoButton.click();
  const dialog = page.locator("dialog.child-photo-viewer");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "하민" })).toBeVisible();
  await expect(dialog.locator(".child-photo-viewer-age")).toHaveText("생후 12일");

  // Modal opens with focus on the card container (not showing a focus box on 닫기),
  // and Tab / Shift+Tab cleanly move focus to the close button.
  const card = dialog.locator(".child-photo-viewer-card");
  const closeButton = dialog.getByRole("button", { name: "닫기", exact: true });
  await expect(card).toBeFocused();
  await expect(closeButton).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(closeButton).toBeFocused();

  const img = dialog.locator(".child-photo-viewer-img");
  await expect(img).toBeVisible();
  // Close button must not overlap the photo image once the modal animation settles.
  await expect.poll(async () => page.evaluate(() => {
    const close = document.querySelector("dialog.child-photo-viewer .entry-close")?.getBoundingClientRect();
    const photo = document.querySelector("dialog.child-photo-viewer .child-photo-viewer-img")?.getBoundingClientRect();
    if (!close || !photo) return 999;
    return close.bottom - photo.top;
  })).toBeLessThanOrEqual(1);
  // No horizontal overflow while modal is open.
  const overflowModal = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflowModal).toBe(false);

  // Clicking inside the modal card (not the backdrop or close button) must NOT close the modal.
  await dialog.locator(".child-photo-viewer-name").click();
  await expect(dialog).toBeVisible();
  const cardBox = await card.boundingBox();
  expect(cardBox).not.toBeNull();
  await page.mouse.click(cardBox!.x + 12, cardBox!.y + 12);
  await expect(dialog).toBeVisible();

  // Closing via the close button closes the modal and restores focus to the photo button.
  await closeButton.click();
  await expect(dialog).toHaveCount(0);
  await expect(photoButton).toBeFocused();

  // Keyboard Tab clears data-pointer-focus so keyboard focus rings remain visible.
  await page.keyboard.press("Tab");
  await expect(photoButton).not.toHaveAttribute("data-pointer-focus", "true");

  // Closing via Escape closes the modal and restores focus.
  await photoButton.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(photoButton).toBeFocused();

  // Closing via backdrop click closes the modal.
  await photoButton.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);

  // Deleting and re-uploading a photo does not spontaneously reopen the modal.
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "사진 지우기", exact: true }).click();
  await expect(page.getByRole("button", { name: "사진 설정", exact: true })).toBeVisible();
  await uploadChildPhoto(page, "사진 설정");
  await page.getByRole("button", { name: "홈", exact: true }).click();
  await expect(photoButton).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // Japanese locale labels work properly.
  await page.getByRole("button", { name: "더보기", exact: true }).click();
  await page.getByRole("button", { name: "日本語", exact: true }).click();
  await page.getByRole("button", { name: "ホーム", exact: true }).click();
  const jaPhotoButton = page.getByRole("button", { name: "하민のプロフィール写真を拡大表示", exact: true });
  await expect(jaPhotoButton).toBeVisible();
  await jaPhotoButton.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "閉じる", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});
