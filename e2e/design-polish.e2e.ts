import { expect, test, type Page } from "@playwright/test";

const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const fixed = (page: Page, time: string) => page.clock.setFixedTime(new Date("2026-12-17T" + time + "+09:00"));

async function onboard(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("bebestat-locale", "ko");
    localStorage.setItem("bebestat-theme", "light");
  });
  await fixed(page, "09:00:00");
  await page.goto("/");
  await page.getByLabel("표시 이름").fill("첫째");
  await page.getByLabel("출생일 · 필수").fill("2026-06-26");
  await btn(page, "기록 시작하기").click();
  await expect(page.locator(".screen-home")).toBeVisible();
}

async function fillBottle(page: Page, milk = "분유", amount = "120", minutes = "12") {
  await btn(page, "젖병 수유").click();
  await btn(page, milk).click();
  await page.getByLabel("먹은 양", { exact: true }).fill(amount);
  await page.getByLabel("젖병 수유 시간 분").fill(minutes);
}

test("keeps the new bottle action visible and preserves a draft across UI dismissal paths", async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 620 });
  await onboard(page);
  await btn(page, "젖병 수유").click();
  const sheet = page.locator(".bottle-create-sheet");
  await expect(btn(page, "젖병 수유 기록하기")).toBeDisabled();
  await btn(page, "닫기").click();
  await expect(sheet).toHaveCount(0);

  await fillBottle(page);
  await page.getByLabel("젖병 수유 시간 초").fill("30");
  await page.locator(".bottle-create-sheet").evaluate((element) => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); element.scrollTop = 0; });
  const save = btn(page, "젖병 수유 기록하기");
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await save.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  await btn(page, "닫기").click();
  await expect(page.getByRole("dialog", { name: "입력을 그만둘까요?" })).toBeVisible();
  await expect(btn(page, "계속 입력")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(btn(page, "입력 버리기")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("젖병 수유 시간 초")).toHaveValue("30");
  await page.getByLabel("젖병 수유 시간 분").focus();
  await page.keyboard.press("Escape");
  await expect(btn(page, "계속 입력")).toBeFocused();
  await btn(page, "계속 입력").click();
  await expect(page.getByLabel("젖병 수유 시간 분")).toBeFocused();
  await expect(page.getByLabel("먹은 양", { exact: true })).toHaveValue("120");

  await page.touchscreen.tap(5, 5);
  await expect(btn(page, "계속 입력")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("젖병 수유 시간 초")).toHaveValue("30");
  await page.mouse.click(5, 5);
  await expect(btn(page, "계속 입력")).toBeFocused();
  await page.mouse.click(5, 5);
  await expect(page.getByLabel("젖병 수유 시간 초")).toHaveValue("30");
  await btn(page, "닫기").click();
  await btn(page, "입력 버리기").click();
  await expect(sheet).toHaveCount(0);
  await expect(btn(page, "젖병 수유")).toBeFocused();
  await expect(page.locator(".recent-section .record-bottle")).toHaveCount(0);
  await btn(page, "젖병 수유").click();
  await expect(page.getByLabel("먹은 양", { exact: true })).toHaveValue("");
  await expect(btn(page, "젖병 수유 기록하기")).toBeDisabled();
});

test("blocks a changed active profile and restores the draft only to its original child", async ({ page, context }) => {
  await onboard(page);
  const other = await context.newPage();
  await other.goto("/");
  await btn(other, "타임라인").click();
  await btn(other, "아이 추가").click();
  await other.getByLabel("표시 이름").fill("둘째");
  await other.getByLabel("출생일 · 필수").fill("2026-09-26");
  await btn(other, "아이 추가하기").click();
  await btn(other, "홈").click();
  const otherPicker = other.getByLabel("아이 선택");
  await otherPicker.selectOption({ label: "첫째" });
  await expect(page.getByLabel("아이 선택").locator("option:checked")).toHaveText("첫째");
  await fillBottle(page);
  await otherPicker.selectOption({ label: "둘째" });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("선택한 아이가 바뀌었어요");
  await expect(btn(page, "젖병 수유 기록하기")).toBeDisabled();
  await expect(page.getByLabel("먹은 양", { exact: true })).toHaveValue("120");
  await expect(other.locator(".recent-section .record-bottle")).toHaveCount(0);

  await otherPicker.selectOption({ label: "첫째" });
  await expect(btn(page, "젖병 수유 기록하기")).toBeEnabled();
  await btn(page, "젖병 수유 기록하기").click();
  await expect(page.locator(".recent-section .record-bottle")).toHaveCount(1);
  await otherPicker.selectOption({ label: "둘째" });
  await expect(page.getByLabel("아이 선택").locator("option:checked")).toHaveText("둘째");
  await expect(page.locator(".recent-section .record-bottle")).toHaveCount(0);
});

test("reports a local write failure without dropping input, then writes only once after retry", async ({ page }) => {
  await onboard(page);
  await fillBottle(page);
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    let failOnce = true;
    IDBObjectStore.prototype.add = function (...args) {
      if (failOnce && this.name === "careEvents") {
        failOnce = false;
        throw new DOMException("Test-only local write failure", "QuotaExceededError");
      }
      return add.apply(this, args);
    };
  });
  await btn(page, "젖병 수유 기록하기").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("저장하지 못했어요");
  await expect(btn(page, "젖병 수유 기록하기")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(btn(page, "계속 입력")).toBeFocused();
  await btn(page, "계속 입력").click();
  await expect(page.getByLabel("먹은 양", { exact: true })).toHaveValue("120");
  await btn(page, "젖병 수유 기록하기").evaluate((element: HTMLButtonElement) => { element.click(); element.click(); });
  await expect(page.locator(".bottle-create-sheet")).toHaveCount(0);
  await expect(page.locator(".recent-section .record-bottle")).toHaveCount(1);
});

test.use({ hasTouch: true });

test("allows each overlapping point to open its own record while keyboard can open it directly", async ({ page }) => {
  await onboard(page);
  await fixed(page, "10:00:00");
  await fillBottle(page, "분유", "100");
  await btn(page, "젖병 수유 기록하기").click();
  await expect(page.locator(".bottle-create-sheet")).toHaveCount(0);
  await fixed(page, "10:20:00");
  await fillBottle(page, "유축 모유", "40");
  await btn(page, "젖병 수유 기록하기").click();
  await expect(page.locator(".bottle-create-sheet")).toHaveCount(0);
  await fixed(page, "11:05:00");
  await btn(page, "분석").click();
  const target = btn(page, "유축 모유 · 10:20");
  await target.scrollIntoViewIfNeeded();
  const rect = (await target.boundingBox())!;
  await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const choices = page.getByRole("region", { name: "수유 기록을 선택하세요" });
  await expect(choices).toBeVisible();
  const first = choices.getByRole("button", { name: /10:20.*유축 모유/ });
  await expect(first).toBeFocused();
  await first.click();
  const editor = page.getByRole("dialog", { name: "기록 수정" });
  await expect(editor.getByRole("button", { name: "유축 모유" })).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toContainText("40ml");
  await editor.getByRole("button", { name: "닫기" }).click();
  await expect(first).toBeFocused();
  await choices.getByRole("button", { name: "닫기" }).click();
  await expect(choices).toHaveCount(0);
  await target.focus();
  await page.keyboard.press("Enter");
  await expect(editor).toContainText("40ml");
  await expect(choices).toHaveCount(0);
});


test("keeps all five rolling time labels legible at large text on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 });
  await onboard(page);
  await btn(page, "분석").click();
  await btn(page, "최근 24시간").click();
  const ticks = page.locator(".rolling-flow-axis .flow-axis-track span");
  await expect(ticks).toHaveCount(5);
  for (const width of [320, 344, 393, 480]) {
    await page.setViewportSize({ width, height: 620 });
    for (const rootSize of ["16px", "32px"]) {
      await page.evaluate(async (size) => {
        document.documentElement.style.fontSize = size;
        await document.fonts.ready;
      }, rootSize);
      // Use real rendered boxes after the browser has applied new viewport and font metrics.
      await expect.poll(() => ticks.evaluateAll((elements) => {
        const track = elements[0]?.parentElement;
        const firstRow = track?.closest(".analysis-flow")?.querySelector(".flow-row");
        if (!track || !firstRow) return ["missing axis or plot"];
        const axis = track.getBoundingClientRect();
        const plot = firstRow.getBoundingClientRect();
        const labels = elements.map((element) => ({ name: element.textContent, box: element.getBoundingClientRect() }));
        return labels.flatMap(({ name, box: a }, i) => {
          if (a.width <= 0 || a.height <= 0) return [name + " hidden"];
          if (a.top < axis.top || a.bottom > axis.bottom || a.bottom > plot.top) return [name + " outside the axis lane"];
          return labels.slice(i + 1).flatMap(({ name: other, box: b }) =>
            a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top ? [] : [name + " overlaps " + other]);
        });
      }), { message: "rolling ticks at " + width + "px and root font " + rootSize }).toEqual([]);
    }
  }
});

test("discarding a rejected bottle draft does not dismiss a newer timer error", async ({ page }) => {
  await onboard(page);
  await fixed(page, "10:00:00");
  await btn(page, "모유 수유 시작").click();
  await btn(page, "왼쪽 왼쪽부터").click();
  await expect(page.locator(".timer-clock small")).toHaveText("전체 00:00");
  await btn(page, "뒤로").click();
  await expect(page.locator(".active-timer-banner")).toBeVisible();
  await fillBottle(page);
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === "careEvents") throw new Error("Test bottle write failed");
      return add.apply(this, args);
    };
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "careEvents") throw new Error("Test timer write failed");
      return put.apply(this, args);
    };
  });
  await btn(page, "젖병 수유 기록하기").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("저장하지 못했어요");
  await fixed(page, "10:31:00");
  const timerError = page.locator(".local-error");
  await expect(timerError).toContainText("Test timer write failed");
  await page.keyboard.press("Escape");
  await btn(page, "입력 버리기").click();
  await expect(timerError).toContainText("Test timer write failed");
  await expect(page.locator(".active-timer-banner")).toBeVisible();
});
