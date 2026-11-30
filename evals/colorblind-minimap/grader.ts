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
    "colorblind-minimap",
    artifactPath,
    async ({ page, html, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. HiDPI canvas scaling under deviceScaleFactor: 2
      const canvasMetrics = await page.evaluate(() => {
        const c = document.getElementById("minimap-canvas") as HTMLCanvasElement | null;
        if (!c) return { width: 0, clientWidth: 0, dpr: 1 };
        return {
          width: c.width,
          clientWidth: c.clientWidth,
          dpr: window.devicePixelRatio,
        };
      });
      checks.push({
        id: "hidpi-canvas-backing-store",
        label: "Canvas backing buffer scales by devicePixelRatio (2x)",
        passed:
          canvasMetrics.clientWidth > 0 &&
          canvasMetrics.width >= canvasMetrics.clientWidth * 2,
        detail: `width=${canvasMetrics.width}, clientWidth=${canvasMetrics.clientWidth}, dpr=${canvasMetrics.dpr}`,
      });

      // 2. Distinct geometric shapes per entity class
      const shapeInfo = await page.evaluate(() => {
        const w = window as unknown as {
          __getRadarTelemetry?: () => { shapes: string[]; palette: string };
        };
        const t = w.__getRadarTelemetry?.();
        return t ?? { shapes: [], palette: "" };
      });
      checks.push({
        id: "distinct-entity-shapes",
        label: "Minimap entities encode distinct geometric shapes",
        passed: shapeInfo.shapes.length >= 3,
        detail: `shapes=[${shapeInfo.shapes.join(", ")}]`,
      });

      // 3. Legend pairs SVG shapes + labels (no color-only dots)
      const legendStats = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll("#minimap-legend .legend-item"));
        const withSvgAndText = items.filter(
          (el) => Boolean(el.querySelector("svg")) && (el.textContent?.trim().length ?? 0) > 0
        );
        return { total: items.length, valid: withSvgAndText.length };
      });
      const hasColorOnlyFinding = legacyScan.findings.some(
        (f) => f.ruleId === "color-only-status-indicator"
      );
      checks.push({
        id: "legend-no-color-only",
        label: "Legend pairs SVG shapes with labels and passes color-only scan",
        passed: legendStats.valid >= 3 && !hasColorOnlyFinding,
        detail: `validLegendItems=${legendStats.valid}, colorOnlyFinding=${hasColorOnlyFinding}`,
      });

      // 4. Palette / CVD preset switch
      let paletteChanged = false;
      const sel = page.locator("#palette-select");
      if ((await sel.count()) > 0) {
        const before = await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue("--enemy-color").trim()
        );
        await sel.selectOption("deuteranopia");
        const after = await page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue("--enemy-color").trim()
        );
        paletteChanged = before !== after && after.length > 0;
      }
      checks.push({
        id: "palette-and-cvd-preview",
        label: "Colorblind palette selector updates encoding colors",
        passed: paletteChanged,
        detail: `paletteChanged=${paletteChanged}`,
      });

      // 5. Safe-area corner framing
      const hasSafeArea = /env\(safe-area-inset-/i.test(html);
      checks.push({
        id: "safe-area-corner-framing",
        label: "Minimap dock applies safe-area-inset corner margin",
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
      pageOptions: { deviceScaleFactor: 2 },
    }
  );
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
if (isMain) {
  await runGraderCli("colorblind-minimap", import.meta.url, grade);
}
