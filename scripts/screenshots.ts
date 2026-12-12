import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "@playwright/test";

const BASE = process.env.SCREENSHOT_BASE_URL ?? "http://localhost:3000";
const OUT = "screenshots";

const SHOTS: { file: string; path: string; ready: string }[] = [
  { file: "markets.png", path: "/markets", ready: ".pp .table .grp" },
  { file: "asset.png", path: "/asset/nvidia", ready: ".pp .as" },
  { file: "trade.png", path: "/trade/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", ready: ".pp .td" },
  { file: "weekend.png", path: "/weekend", ready: ".pp .main" },
];

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {}
    }
  });
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce" });
  const page = await context.newPage();
  for (const shot of SHOTS) {
    await page.goto(`${BASE}${shot.path}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForSelector(shot.ready, { timeout: 90_000 });
    await settle(page);
    await page.screenshot({ path: `${OUT}/${shot.file}` });
    console.log(`saved ${OUT}/${shot.file}`);
  }
  await browser.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
