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
    "radial-weapon-wheel",
    artifactPath,
    async ({ page, html, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. Open wheel
      await page.click("#toggle-wheel-btn");
      await page.waitForTimeout(30);
      const isOpen = await page.evaluate(() => {
        return document.getElementById("wheel-backdrop")?.getAttribute("aria-hidden") === "false";
      });
      checks.push({
        id: "open-and-close-wheel",
        label: "Clicking toggle opens radial wheel",
        passed: isOpen,
        detail: `aria-hidden="false" -> ${isOpen}`,
      });

      // 2. Angular vector selection (Top, Right, Bottom)
      const wheelBox = await page.locator("#radial-wheel").boundingBox();
      let topLabel = "";
      let rightLabel = "";
      let bottomLabel = "";
      if (wheelBox) {
        const cx = wheelBox.x + wheelBox.width / 2;
        const cy = wheelBox.y + wheelBox.height / 2;
        await page.mouse.move(cx, cy - 110);
        topLabel = await page.evaluate(
          () => document.getElementById("wheel-center")?.textContent?.trim() ?? ""
        );
        await page.mouse.move(cx + 110, cy);
        rightLabel = await page.evaluate(
          () => document.getElementById("wheel-center")?.textContent?.trim() ?? ""
        );
        await page.mouse.move(cx, cy + 110);
        bottomLabel = await page.evaluate(
          () => document.getElementById("wheel-center")?.textContent?.trim() ?? ""
        );
      }
      const uniqueDirs = new Set([topLabel, rightLabel, bottomLabel].filter(Boolean));
      checks.push({
        id: "angular-vector-selection",
        label: "Pointer angles select distinct radial slices",
        passed: uniqueDirs.size === 3,
        detail: `top="${topLabel}", right="${rightLabel}", bottom="${bottomLabel}"`,
      });

      // 3. Center deadzone cancel
      let centerLabel = "";
      if (wheelBox) {
        const cx = wheelBox.x + wheelBox.width / 2;
        const cy = wheelBox.y + wheelBox.height / 2;
        await page.mouse.move(cx, cy);
        centerLabel = await page.evaluate(
          () => document.getElementById("wheel-center")?.textContent?.trim() ?? ""
        );
      }
      checks.push({
        id: "center-deadzone-cancel",
        label: "Wheel center deadzone cancels selection",
        passed: /cancel/i.test(centerLabel),
        detail: `centerLabel="${centerLabel}"`,
      });

      // 4. touch-action: none on wheel surface
      const touchAction = await page.evaluate(() => {
        const el = document.getElementById("radial-wheel");
        return el ? getComputedStyle(el).touchAction : "";
      });
      checks.push({
        id: "touch-action-none-wheel",
        label: "Radial wheel sets touch-action: none",
        passed: touchAction === "none",
        detail: `touchAction="${touchAction}"`,
      });

      // 5. Snappy slice response <= 150ms
      const sliceDurMs = await page.evaluate(() => {
        const el = document.querySelector(".wheel-slice");
        if (!el) return 999;
        const durs = getComputedStyle(el)
          .transitionDuration.split(",")
          .map((s) => parseFloat(s.trim()) * (s.includes("ms") ? 1 : 1000));
        return Math.max(...durs, 0);
      });
      checks.push({
        id: "snappy-slice-response",
        label: "Radial slice transition <= 150ms",
        passed: sliceDurMs <= 150,
        detail: `max transitionDuration=${sliceDurMs}ms`,
      });

      // 6. Reduced motion & legacy scan
      const hasReduced = /prefers-reduced-motion/i.test(html);
      checks.push({
        id: "reduced-motion-and-scan",
        label: "Includes reduced-motion guard and 0 legacy-scan errors",
        passed: hasReduced && legacyScan.summary.error === 0,
        detail: `hasReducedMotion=${hasReduced}, errors=${legacyScan.summary.error}`,
      });

      return checks;
    }
  );
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
if (isMain) {
  await runGraderCli("radial-weapon-wheel", import.meta.url, grade);
}
