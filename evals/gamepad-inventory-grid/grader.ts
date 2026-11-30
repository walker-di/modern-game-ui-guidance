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
    "gamepad-inventory-grid",
    artifactPath,
    async ({ page, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];
      const firstSlot = page.locator(".inv-slot").first();
      await firstSlot.focus();
      await page.waitForTimeout(40);

      // 1. Focus-visible ring
      const focusStyle = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return { outlineStyle: "none", outlineWidth: "0px", boxShadow: "none" };
        const cs = getComputedStyle(el);
        return {
          outlineStyle: cs.outlineStyle,
          outlineWidth: cs.outlineWidth,
          boxShadow: cs.boxShadow,
        };
      });
      const hasFocusRing =
        (focusStyle.outlineStyle !== "none" && parseFloat(focusStyle.outlineWidth) >= 2) ||
        focusStyle.boxShadow !== "none";
      checks.push({
        id: "focus-visible-ring",
        label: "Focused inventory slot shows visible outline/ring",
        passed: hasFocusRing,
        detail: `outline=${focusStyle.outlineWidth} ${focusStyle.outlineStyle}, boxShadow=${focusStyle.boxShadow}`,
      });

      // 2. Spatial 2D arrow navigation (Right -> +1, Down -> +4)
      await page.keyboard.press("ArrowRight");
      const idxAfterRight = await page.evaluate(() => {
        const slots = Array.from(document.querySelectorAll(".inv-slot"));
        return slots.indexOf(document.activeElement as Element);
      });
      await page.keyboard.press("ArrowDown");
      const idxAfterDown = await page.evaluate(() => {
        const slots = Array.from(document.querySelectorAll(".inv-slot"));
        return slots.indexOf(document.activeElement as Element);
      });
      checks.push({
        id: "spatial-2d-arrow-nav",
        label: "ArrowRight moves col+1 and ArrowDown moves row+1",
        passed: idxAfterRight === 1 && idxAfterDown === 5,
        detail: `afterRight=${idxAfterRight}, afterDown=${idxAfterDown}`,
      });

      // 3. Snappy focus transition <= 150ms
      const transitionMs = await page.evaluate(() => {
        const el = document.querySelector(".inv-slot");
        if (!el) return 999;
        const durs = getComputedStyle(el)
          .transitionDuration.split(",")
          .map((s) => parseFloat(s.trim()) * (s.includes("ms") ? 1 : 1000));
        return Math.max(...durs, 0);
      });
      checks.push({
        id: "snappy-focus-transition",
        label: "Slot transition duration <= 150ms",
        passed: transitionMs <= 150,
        detail: `max transitionDuration=${transitionMs}ms`,
      });

      // 4. Comparison panel updates on focus move with delta
      const compareText = await page.evaluate(() => {
        const name = document.getElementById("item-name")?.textContent ?? "";
        const atk = document.getElementById("stat-atk")?.textContent ?? "";
        return { name, atk };
      });
      const updatesWithDelta =
        compareText.name !== "Iron Sabre" && /[+-]\d+/.test(compareText.atk);
      checks.push({
        id: "comparison-panel-updates",
        label: "Comparison panel updates with stat deltas on focus",
        passed: updatesWithDelta,
        detail: `item="${compareText.name}", atk="${compareText.atk}"`,
      });

      // 5. ARIA grid semantics
      const ariaInfo = await page.evaluate(() => {
        const grid = document.getElementById("inv-grid");
        const cells = document.querySelectorAll('.inv-slot[role="gridcell"]');
        return {
          gridRole: grid?.getAttribute("role") ?? "",
          cellCount: cells.length,
        };
      });
      checks.push({
        id: "aria-grid-semantics",
        label: "Exposes role=grid and role=gridcell attributes",
        passed: ariaInfo.gridRole === "grid" && ariaInfo.cellCount === 16,
        detail: `gridRole="${ariaInfo.gridRole}", gridcells=${ariaInfo.cellCount}`,
      });

      // 6. Zero legacy-scan errors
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
  await runGraderCli("gamepad-inventory-grid", import.meta.url, grade);
}
