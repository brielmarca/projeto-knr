import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

const snapshot = JSON.parse(
  readFileSync(
    new URL("../../contracts/fixtures/memory-snapshot.json", import.meta.url),
    "utf8",
  ),
);

const processes = [
  {
    pid: 21,
    name: "VALORANT-Win64-Shipping.exe",
    workingSetBytes: 300,
  },
  { pid: 20, name: "cs2.exe", workingSetBytes: 200 },
  {
    pid: 19,
    name: "<img src=x onerror=window.injected=true>",
    workingSetBytes: 100,
  },
];

async function stubIpc(page, { response = snapshot, deferred = false } = {}) {
  await page.addInitScript(
    ({ response, deferred }) => {
      window.isTauri = true;
      window.ipcCalls = [];
      window.__TAURI_INTERNALS__ = {
        invoke: (command) => {
          window.ipcCalls.push(command);
          return new Promise((resolve) => {
            window.finishMemory = () => resolve(response);
            if (!deferred) window.finishMemory();
          });
        },
      };
    },
    { response, deferred },
  );
}

test("production shows game detection as unavailable without fake results", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/");
  const panel = page.locator("#game-detection");
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "Game detection" }),
  ).toBeVisible();
  await expect(panel.getByRole("article")).toHaveCount(3);
  for (const name of ["VALORANT", "Fortnite", "Counter-Strike 2"]) {
    const card = panel.getByRole("article", { name });
    await expect(card).toContainText("Telemetry unavailable");
    await expect(card).toContainText("Active match");
    await expect(card).toContainText("Unknown");
  }
  await expect(panel.getByText("Name match only")).toHaveCount(0);
  await expect(panel.getByText("Identity verified")).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("validated process snapshots produce name-match candidates but never a verified identity or match", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await stubIpc(page, { response: { ...snapshot, processes } });
  await page.goto("/");
  await expect(page.locator("#app")).toHaveAttribute("data-source", "native");
  const panel = page.locator("#game-detection");
  await expect(panel).toContainText("Read-only check of the one-time startup");
  const valorant = panel.getByRole("article", { name: "VALORANT" });
  const fortnite = panel.getByRole("article", { name: "Fortnite" });
  const cs2 = panel.getByRole("article", { name: "Counter-Strike 2" });
  for (const card of [valorant, cs2]) {
    await expect(card).toContainText("Name match only");
    await expect(card).toContainText("Identity is unverified");
    await expect(card).toContainText("Active match");
    await expect(card).toContainText("Unknown");
  }
  await expect(fortnite).toContainText("Not in snapshot");
  await expect(fortnite).toContainText(
    "does not prove the game is not installed",
  );
  await expect(panel.getByText("Identity verified")).toHaveCount(0);
  await expect(panel.getByText(/in match/i)).toHaveCount(0);
  await expect(panel.locator("button")).toHaveCount(0);
  await expect(panel.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
  expect(await page.evaluate(() => window.ipcCalls)).toEqual([
    "collect_system_snapshot",
  ]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

for (const [label, processList, expected] of [
  ["empty", [], "Not in snapshot"],
  ["missing", undefined, "Telemetry unavailable"],
  ["null", null, "Telemetry unavailable"],
]) {
  test(`game detection distinguishes ${label} process telemetry`, async ({
    page,
  }) => {
    await stubIpc(page, {
      response: { ...snapshot, processes: processList },
    });
    await page.goto("/");
    const panel = page.locator("#game-detection");
    await expect(panel.getByRole("article")).toHaveCount(3);
    for (const name of ["VALORANT", "Fortnite", "Counter-Strike 2"]) {
      await expect(panel.getByRole("article", { name })).toContainText(
        expected,
      );
    }
    if (label === "empty") {
      await expect(panel.getByText("Name match only")).toHaveCount(0);
    }
  });
}

test("a deferred snapshot updates game cards without resetting focus", async ({
  page,
}) => {
  await stubIpc(page, {
    response: { ...snapshot, processes: [{ ...processes[1] }] },
    deferred: true,
  });
  await page.goto("/");
  const panel = page.locator("#game-detection");
  await expect(
    panel.getByRole("article", { name: "Counter-Strike 2" }),
  ).toContainText("Telemetry unavailable");
  const advanced = page.getByRole("button", { name: "Advanced", exact: true });
  await advanced.click();
  await page.evaluate(() => window.finishMemory());
  await expect(page.locator("#app")).toHaveAttribute("data-source", "native");
  await expect(
    panel.getByRole("article", { name: "Counter-Strike 2" }),
  ).toContainText("Name match only");
  await expect(advanced).toBeFocused();
  await expect(advanced).toHaveAttribute("aria-pressed", "true");
});

test("an invalid process list keeps every game card unavailable", async ({
  page,
}) => {
  await stubIpc(page, {
    response: {
      ...snapshot,
      processes: [
        {
          pid: 21,
          name: "cs2.exe",
          workingSetBytes: 200,
          path: "C:\\Games\\cs2.exe",
        },
      ],
    },
  });
  await page.goto("/");
  await expect(page.locator("#app")).toHaveAttribute(
    "data-source",
    "unavailable",
  );
  const panel = page.locator("#game-detection");
  await expect(panel.getByRole("article")).toHaveCount(3);
  for (const name of ["VALORANT", "Fortnite", "Counter-Strike 2"]) {
    await expect(panel.getByRole("article", { name })).toContainText(
      "Telemetry unavailable",
    );
  }
  await expect(panel.getByText("Name match only")).toHaveCount(0);
  await expect(panel.getByText("Identity verified")).toHaveCount(0);
  await expect(panel.locator("#game-detection-status")).toHaveText(
    /Game detection unavailable/,
  );
});

test("all three candidates are announced in roadmap order without verified identity", async ({
  page,
}) => {
  await stubIpc(page, {
    response: {
      ...snapshot,
      processes: [
        {
          pid: 21,
          name: "VALORANT-Win64-Shipping.exe",
          workingSetBytes: 300,
        },
        {
          pid: 20,
          name: "FortniteClient-Win64-Shipping.exe",
          workingSetBytes: 200,
        },
        { pid: 19, name: "CS2.EXE", workingSetBytes: 100 },
      ],
    },
  });
  await page.goto("/");
  const panel = page.locator("#game-detection");
  await expect(panel.getByRole("article")).toHaveCount(3);
  for (const name of ["VALORANT", "Fortnite", "Counter-Strike 2"]) {
    const card = panel.getByRole("article", { name });
    await expect(card).toContainText("Name match only");
    await expect(card).toContainText("Identity is unverified");
    await expect(card).toContainText("Active match");
    await expect(card).toContainText("Unknown");
  }
  await expect(panel.locator("#game-detection-status")).toHaveText(
    /Name match only: VALORANT, Fortnite, Counter-Strike 2\. Active match unknown\./,
  );
  await expect(panel.getByText("Identity verified")).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("a deferred snapshot updates the same live region node in place", async ({
  page,
}) => {
  await stubIpc(page, {
    response: {
      ...snapshot,
      processes: [{ pid: 20, name: "cs2.exe", workingSetBytes: 200 }],
    },
    deferred: true,
  });
  await page.goto("/");
  const live = page.locator("#game-detection-status");
  await expect(live).toHaveAttribute("aria-live", "polite");
  await expect(live).toHaveText(/Game detection unavailable/);
  await page.evaluate(() => {
    const node = document.querySelector("#game-detection-status");
    if (node) node.setAttribute("data-persisted", "yes");
  });
  await page.evaluate(() => window.finishMemory());
  await expect(page.locator("#app")).toHaveAttribute("data-source", "native");
  await expect(live).toHaveText(
    /Name match only: Counter-Strike 2\. Active match unknown\./,
  );
  await expect(live).toHaveAttribute("data-persisted", "yes");
});
