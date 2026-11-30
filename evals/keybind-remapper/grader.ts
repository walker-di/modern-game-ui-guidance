import type { Browser } from "playwright";
import {
  runGraderCli,
  runTaskGrader,
  type CheckResult,
  type TaskGradeResult,
} from "../shared/grader-harness.ts";

export async function grade(
  artifactPath: string,
  browser?: Browser
): Promise<TaskGradeResult> {
  return runTaskGrader(
    "keybind-remapper",
    artifactPath,
    async ({ page, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. Capture & rebind updates live HUD prompt
      await page.click("#bind-jump");
      await page.keyboard.press("k");
      await page.waitForTimeout(30);
      const afterRebind = await page.evaluate(() => ({
        jumpText: document.getElementById("bind-jump")?.textContent?.trim() ?? "",
        promptText: document.getElementById("live-prompt")?.textContent?.trim() ?? "",
      }));
      checks.push({
        id: "capture-and-rebind-updates-prompt",
        label: "Rebinding Jump to K updates binding and live HUD prompt",
        passed:
          afterRebind.jumpText.toUpperCase() === "K" &&
          afterRebind.promptText.includes("[K]"),
        detail: `jump="${afterRebind.jumpText}", prompt="${afterRebind.promptText}"`,
      });

      // 2. Escape cancels capture without overwriting
      await page.click("#bind-jump");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(30);
      const afterEsc = await page.evaluate(
        () => document.getElementById("bind-jump")?.textContent?.trim() ?? ""
      );
      checks.push({
        id: "escape-cancels-capture",
        label: "Pressing Escape cancels key capture and keeps previous bind",
        passed: afterEsc.toUpperCase() === "K",
        detail: `jumpAfterEsc="${afterEsc}"`,
      });

      // 3. Conflict detection & clean swap
      await page.click("#bind-jump");
      await page.keyboard.press("Shift");
      await page.waitForTimeout(30);
      const conflictVisible = await page
        .locator("#conflict-banner")
        .isVisible()
        .catch(() => false);
      if (conflictVisible) {
        await page.click("#confirm-swap-btn");
        await page.waitForTimeout(30);
      }
      const bindingsAfterSwap = await page.evaluate(() => {
        const w = window as unknown as { __getBindings?: () => Record<string, string> };
        return w.__getBindings ? w.__getBindings() : {};
      });
      const values = Object.values(bindingsAfterSwap);
      const noDuplicates = new Set(values).size === values.length;
      checks.push({
        id: "conflict-detection-and-swap",
        label: "Binding colliding key surfaces conflict alert and swaps cleanly",
        passed:
          conflictVisible &&
          noDuplicates &&
          bindingsAfterSwap.jump === "Shift" &&
          bindingsAfterSwap.dash?.toUpperCase() === "K",
        detail: `conflictVisible=${conflictVisible}, bindings=${JSON.stringify(bindingsAfterSwap)}`,
      });

      // 4. Reset defaults
      const resetBtn = page.locator("#reset-defaults-btn");
      let restoredDefault = false;
      if ((await resetBtn.count()) > 0) {
        await resetBtn.click();
        const b = await page.evaluate(() => {
          const w = window as unknown as { __getBindings?: () => Record<string, string> };
          return w.__getBindings ? w.__getBindings() : {};
        });
        restoredDefault = b.jump === "Space" && b.dash === "Shift";
      }
      checks.push({
        id: "reset-defaults-restores",
        label: "Reset Defaults restores initial keybinds",
        passed: restoredDefault,
        detail: `restoredDefault=${restoredDefault}`,
      });

      // 5. Focus-visible & aria-live (press Tab after reset so keyboard modality activates :focus-visible)
      await page.keyboard.press("Tab");
      const a11y = await page.evaluate(() => {
        const btn = document.activeElement as HTMLElement | null;
        const cs = btn ? getComputedStyle(btn) : null;
        const live = document.querySelector("[aria-live]");
        return {
          outlineStyle: cs?.outlineStyle ?? "none",
          outlineWidth: parseFloat(cs?.outlineWidth ?? "0"),
          hasLive: Boolean(live),
        };
      });
      checks.push({
        id: "focus-visible-accessibility",
        label: "Keybind controls have focus-visible ring and aria-live status",
        passed: a11y.outlineStyle !== "none" && a11y.outlineWidth >= 2 && a11y.hasLive,
        detail: `outline=${a11y.outlineWidth}px ${a11y.outlineStyle}, hasLive=${a11y.hasLive}`,
      });

      // 6. Legacy scan 0 errors
      checks.push({
        id: "zero-legacy-scan-errors",
        label: "Zero legacy-scan error findings",
        passed: legacyScan.summary.error === 0,
        detail: `errors=${legacyScan.summary.error}, warns=${legacyScan.summary.warn}`,
      });

      return checks;
    }
  );
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
if (isMain) {
  await runGraderCli("keybind-remapper", import.meta.url, grade);
}
