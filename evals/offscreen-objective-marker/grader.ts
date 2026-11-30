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
    "offscreen-objective-marker",
    artifactPath,
    async ({ page, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. On-screen centered tracking uses transform: translate3d, never style.left/top
      await page.evaluate(() => {
        const w = window as unknown as { __setCamera?: (x: number, y: number) => void };
        w.__setCamera?.(0, 0);
      });
      await page.waitForTimeout(40);
      const onScreen = await page.evaluate(() => {
        const m = document.getElementById("objective-marker");
        if (!m) return null;
        const cs = getComputedStyle(m);
        return {
          styleLeft: m.style.left,
          styleTop: m.style.top,
          transform: cs.transform,
          offscreen: m.getAttribute("data-offscreen"),
          rect: m.getBoundingClientRect(),
        };
      });
      const usesTranslate3d =
        Boolean(onScreen) &&
        onScreen!.styleLeft === "" &&
        onScreen!.styleTop === "" &&
        onScreen!.transform !== "none";
      checks.push({
        id: "compositor-translate3d-positioning",
        label: "Marker moves via transform instead of style.left/top",
        passed: usesTranslate3d,
        detail: `left="${onScreen?.styleLeft}", top="${onScreen?.styleTop}", transform="${onScreen?.transform}"`,
      });

      // 2. Panning camera far away clamps marker inside safe viewport perimeter
      await page.evaluate(() => {
        const w = window as unknown as { __setCamera?: (x: number, y: number) => void };
        w.__setCamera?.(-1600, -900);
      });
      await page.waitForTimeout(40);
      const offScreen = await page.evaluate(() => {
        const m = document.getElementById("objective-marker");
        if (!m) return null;
        const r = m.getBoundingClientRect();
        return {
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
          offscreen: m.getAttribute("data-offscreen"),
          vw: window.innerWidth,
          vh: window.innerHeight,
        };
      });
      const clampedInViewport =
        Boolean(offScreen) &&
        offScreen!.offscreen === "true" &&
        offScreen!.cx >= 40 &&
        offScreen!.cx <= offScreen!.vw - 40 &&
        offScreen!.cy >= 40 &&
        offScreen!.cy <= offScreen!.vh - 40;
      checks.push({
        id: "offscreen-edge-clamping",
        label: "Offscreen target clamps inside safe viewport perimeter",
        passed: clampedInViewport,
        detail: `data-offscreen=${offScreen?.offscreen}, center=(${offScreen?.cx.toFixed(0)}, ${offScreen?.cy.toFixed(0)})`,
      });

      // 3. On-screen state sets data-offscreen="false"
      checks.push({
        id: "onscreen-unclamped-tracking",
        label: "Centered target reports data-offscreen=false near center",
        passed:
          onScreen?.offscreen === "false" &&
          Math.abs((onScreen.rect.left + onScreen.rect.width / 2) - 640) < 80,
        detail: `onScreen.offscreen=${onScreen?.offscreen}, centerX=${onScreen ? (onScreen.rect.left + onScreen.rect.width / 2).toFixed(0) : "n/a"}`,
      });

      // 4. Distance counter tabular-nums
      const distFvn = await page.evaluate(() => {
        const el = document.getElementById("marker-distance");
        return el ? getComputedStyle(el).fontVariantNumeric : "";
      });
      checks.push({
        id: "distance-counter-tabular-nums",
        label: "Distance readout uses tabular-nums",
        passed: distFvn.includes("tabular-nums"),
        detail: `fontVariantNumeric=${distFvn}`,
      });

      // 5. No rAF layout thrash
      const hasThrash = legacyScan.findings.some(
        (f) => f.ruleId === "raf-dom-layout-thrash"
      );
      checks.push({
        id: "no-raf-layout-thrash",
        label: "Zero raf-dom-layout-thrash findings",
        passed: !hasThrash,
        detail: `rafLayoutThrash=${hasThrash}`,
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
  await runGraderCli("offscreen-objective-marker", import.meta.url, grade);
}
