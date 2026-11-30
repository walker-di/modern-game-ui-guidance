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
    "mobile-touch-hud",
    artifactPath,
    async ({ page, html, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. Dynamic viewport 100dvh
      const usesDvh = /\b100dvh\b/.test(html);
      checks.push({
        id: "dynamic-viewport-100dvh",
        label: "Game shell uses 100dvh dynamic viewport height",
        passed: usesDvh,
        detail: `uses100dvh=${usesDvh}`,
      });

      // 2. touch-action: none on joystick & canvas
      const touchActions = await page.evaluate(() => {
        const joy = document.getElementById("virtual-joystick");
        const canvas = document.getElementById("game-canvas");
        return {
          joystick: joy ? getComputedStyle(joy).touchAction : "",
          canvas: canvas ? getComputedStyle(canvas).touchAction : "",
        };
      });
      checks.push({
        id: "touch-action-none-surface",
        label: "Virtual joystick and game canvas declare touch-action: none",
        passed: touchActions.joystick === "none" && touchActions.canvas === "none",
        detail: `joystick=${touchActions.joystick}, canvas=${touchActions.canvas}`,
      });

      // 3. Minimum 44x44px touch targets
      const minTarget = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll(".touch-action-btn"));
        if (btns.length === 0) return { minW: 0, minH: 0 };
        let minW = Infinity;
        let minH = Infinity;
        for (const b of btns) {
          const r = b.getBoundingClientRect();
          minW = Math.min(minW, r.width);
          minH = Math.min(minH, r.height);
        }
        return { minW, minH };
      });
      checks.push({
        id: "minimum-touch-targets",
        label: "Touch action buttons meet >= 44x44px target size",
        passed: minTarget.minW >= 44 && minTarget.minH >= 44,
        detail: `minSize=${minTarget.minW.toFixed(0)}x${minTarget.minH.toFixed(0)}px`,
      });

      // 4. Joystick deadzone + normalized drag
      const joyBox = await page.locator("#virtual-joystick").boundingBox();
      let deadzoneVec = "missing";
      let draggedVec = "missing";
      if (joyBox) {
        const cx = joyBox.x + joyBox.width / 2;
        const cy = joyBox.y + joyBox.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.mouse.move(cx + 2, cy);
        deadzoneVec = await page.evaluate(
          () => document.getElementById("stick-vector")?.textContent?.trim() ?? ""
        );
        await page.mouse.move(cx + 38, cy);
        draggedVec = await page.evaluate(
          () => document.getElementById("stick-vector")?.textContent?.trim() ?? ""
        );
        await page.mouse.up();
      }
      const [dxStr] = draggedVec.split(",");
      const draggedX = Number(dxStr);
      checks.push({
        id: "joystick-drag-and-deadzone",
        label: "Joystick filters 2px jitter in deadzone and outputs normalized drag",
        passed: deadzoneVec === "0.00, 0.00" && draggedX > 0.5,
        detail: `deadzone="${deadzoneVec}", dragged="${draggedVec}"`,
      });

      // 5. Safe-area insets
      const hasSafeArea = /env\(safe-area-inset-/i.test(html);
      checks.push({
        id: "safe-area-insets-present",
        label: "HUD declares env(safe-area-inset-*) padding",
        passed: hasSafeArea,
        detail: `hasSafeArea=${hasSafeArea}`,
      });

      // 6. Legacy scan 0 errors
      checks.push({
        id: "zero-legacy-scan-errors",
        label: "Zero legacy-scan error findings",
        passed: legacyScan.summary.error === 0,
        detail: `errors=${legacyScan.summary.error}, warns=${legacyScan.summary.warn}`,
      });

      return checks;
    },
    {
      browser,
      pageOptions: { viewport: { width: 844, height: 390 }, hasTouch: true },
    }
  );
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
if (isMain) {
  await runGraderCli("mobile-touch-hud", import.meta.url, grade);
}
