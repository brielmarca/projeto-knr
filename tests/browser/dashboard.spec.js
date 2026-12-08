import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("keyboard controls, search, mode and sample analysis work without changing the system", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Advanced", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("cache");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Clean Temporary & Shader Cache" })
    .click();
  await expect(page.locator("#tools")).toBeFocused();
  await page
    .getByRole("button", { name: "Analyze my PC", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Sample review ready" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Review cache", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Apply optimization" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Review cache", exact: true }),
  ).toBeFocused();
});

test("production never presents sample telemetry, even with a mock query parameter", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?mock=true");
  await expect(page.locator("#app")).toHaveAttribute(
    "data-source",
    "unavailable",
  );
  await expect(page.getByText("Ryzen 7 7800X3D")).toHaveCount(0);
  await expect(page.getByText("+12.4%", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText("Windows telemetry · Not connected"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Analyze my PC", exact: true })
    .click();
  await expect(page.locator("#analysis-feedback")).toHaveText(
    "Windows engine not connected. Connect the engine and try again.",
  );
  await expect(
    page.getByRole("button", { name: "Analyze my PC", exact: true }),
  ).toBeEnabled();
});

for (const [width, height] of [
  [1440, 900],
  [1920, 1080],
  [1366, 768],
  [1280, 720],
]) {
  test(`desktop ${width}x${height}: layout and accessibility`, async ({
    page,
  }, testInfo) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const header = await page.locator(".topbar").boundingBox();
    expect(header?.height).toBe(64);
    const core = await page.locator(".orb-core").boundingBox();
    const storage = await page.locator(".orb-storage").boundingBox();
    expect(storage.x + storage.width).toBeLessThan(core.x);
    for (const link of await page
      .getByRole("navigation")
      .getByRole("link")
      .all()) {
      const box = await link.boundingBox();
      expect(box?.height).toBeLessThan(45);
    }
    const result = await new AxeBuilder({ page }).analyze();
    expect(result.violations).toEqual([]);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`dashboard-${width}.png`),
      fullPage: true,
    });
  });
}

test("search escapes input, returns empty state, and dialog is keyboard accessible", async ({
  page,
}) => {
  await page.goto("/");
  const trigger = page.getByRole("button", {
    name: "Search modules (Control K)",
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Search Flaivor Boost", exact: true }),
  ).toBeVisible();
  await page.getByRole("searchbox").fill("<img src=x onerror=alert(1)>");
  await expect(
    page.getByText("No matching modules. Try “cache” or “power”."),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("Flaivor Boost brand is visible in the dashboard and browser title", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Flaivor Boost — System dashboard");
  await expect(
    page.getByRole("link", { name: "Flaivor Boost home" }),
  ).toBeVisible();
});

test("Flaivor Glass uses a light translucent theme in production", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/");
  const theme = await page.locator(".hero").evaluate((element) => ({
    scheme: getComputedStyle(document.documentElement).colorScheme,
    surface: getComputedStyle(element).backgroundColor,
    radius: parseFloat(getComputedStyle(element).borderTopLeftRadius),
  }));
  expect(theme.scheme).toBe("light");
  expect(theme.surface).toBe("rgba(255, 255, 255, 0.88)");
  expect(theme.radius).toBeGreaterThanOrEqual(20);
  await expect(page.locator("#app")).toHaveAttribute(
    "data-source",
    "unavailable",
  );
});

test("approved FB logo is loaded in both app pages", async ({ page }) => {
  for (const url of ["/", "http://127.0.0.1:4173/code.html"]) {
    await page.goto(url);
    const logo = page.locator(".brand-mark img");
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute("src", "/flaivor-logo-transparent.png");
    await expect.poll(() => logo.evaluate((img) => img.naturalWidth)).toBe(192);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      "/flaivor-logo-transparent.png",
    );
  }
});

test("competitive boost reviews services without changing Windows", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Review Boost" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Boost profiles" }),
  ).toBeVisible();
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await dialog.getByRole("checkbox", { name: /Fax/ }).check();
  await expect(dialog.getByRole("status")).toHaveText(
    "1 services selected for review. 0 debloat categories selected. No changes applied.",
  );
  await expect(
    dialog.getByRole("button", { name: "Apply selected profile" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("link", { name: "Download wallpaper" }),
  ).toHaveAttribute("href", "/flaivor-wallpaper.jpg");
  await expect(dialog.locator(".boost-wallpaper")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Review Boost" }),
  ).toBeFocused();
});

test("Liquid Glass renders SVG refraction and supports lightweight mode", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/");
  await expect(page.locator("html")).toHaveAttribute("data-glass", "liquid");
  await expect(
    page.locator("#flaivor-glass-rim feDisplacementMap"),
  ).toHaveCount(1);
  const filter = await page
    .locator(".topbar")
    .evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(filter).toContain("flaivor-glass-rim");
  const asset = await page.request.get("/glass-rim-wide.png");
  expect(asset.ok()).toBe(true);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Lightweight", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Lightweight", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".topbar")).toHaveCSS("backdrop-filter", "none");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-glass",
    "lightweight",
  );
  await expect(page.locator(".topbar")).toHaveCSS("backdrop-filter", "none");
});
test("forced colors disables refraction", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");
  await expect(page.locator(".topbar")).toHaveCSS("backdrop-filter", "none");
});

test("workload profiles isolate deep debloat and clear consent on switching", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Review Boost" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("radio", { name: /Daily & Work/ }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("checkbox", { name: /Microsoft 365 \/ Office/ }),
  ).toHaveCount(0);
  await dialog.getByRole("radio", { name: /Competitive Extreme/ }).check();
  const office = dialog.getByRole("checkbox", {
    name: /Microsoft 365 \/ Office/,
  });
  await expect(office).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /I understand the loss/ }).check();
  await office.check();
  await expect(dialog.getByRole("status")).toContainText(
    "1 debloat categories selected",
  );
  await expect(
    dialog.getByRole("button", { name: "Apply selected profile" }),
  ).toBeDisabled();
  await dialog.getByRole("radio", { name: /Story & RPG/ }).check();
  await expect(office).toHaveCount(0);
  await dialog.getByRole("radio", { name: /Online & Co-op/ }).check();
  await expect(
    dialog.getByText("Voice chat and controllers", { exact: true }),
  ).toBeVisible();
  await dialog.getByRole("radio", { name: /Competitive Extreme/ }).check();
  await expect(office).not.toBeChecked();
  await expect(office).toBeDisabled();
});
