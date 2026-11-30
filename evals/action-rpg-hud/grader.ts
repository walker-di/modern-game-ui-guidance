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
    "action-rpg-hud",
    artifactPath,
    async ({ page, html, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. Canvas click pass-through
      await page.mouse.click(640, 360);
      await page.waitForTimeout(40);
      const hitsAfterClick = await page.evaluate(() => {
        return Number(document.getElementById("combo-counter")?.textContent?.trim() ?? "0");
      });
      checks.push({
        id: "canvas-click-passthrough",
        label: "Canvas receives clicks through HUD overlay",
        passed: hitsAfterClick >= 1,
        detail: `combo-counter after center click = ${hitsAfterClick}`,
      });

      // 2. Computed tabular-nums & zero width jitter between 111 and 888
      const tabularInfo = await page.evaluate(() => {
        const el = document.getElementById("hp-counter");
        if (!el) return { found: false, fvn: "", delta: 999 };
        const cs = getComputedStyle(el);
        const orig = el.textContent;
        el.textContent = "111";
        const w1 = el.getBoundingClientRect().width;
        el.textContent = "888";
        const w2 = el.getBoundingClientRect().width;
        el.textContent = orig;
        return {
          found: true,
          fvn: cs.fontVariantNumeric,
          delta: Math.abs(w2 - w1),
        };
      });
      checks.push({
        id: "tabular-nums-computed-and-stable",
        label: "HUD counter has tabular-nums and stable width",
        passed:
          tabularInfo.found &&
          tabularInfo.fvn.includes("tabular-nums") &&
          tabularInfo.delta <= 0.5,
        detail: `fontVariantNumeric=${tabularInfo.fvn}, widthDelta=${tabularInfo.delta.toFixed(2)}px`,
      });

      // 3. Compositor-only bar transition (transform, not width)
      const barBefore = await page.evaluate(() => {
        const fill = document.getElementById("hp-fill");
        if (!fill) return null;
        const cs = getComputedStyle(fill);
        return {
          transitionProperty: cs.transitionProperty,
          width: fill.style.width,
          transform: cs.transform,
        };
      });
      await page.evaluate(() => {
        const w = window as unknown as { __takeDamage?: (n: number) => void };
        w.__takeDamage?.(300);
      });
      await page.waitForTimeout(30);
      const barAfter = await page.evaluate(() => {
        const fill = document.getElementById("hp-fill");
        const trail = document.getElementById("hp-trail");
        return {
          fillWidthAttr: fill?.style.width ?? "",
          fillTransform: fill ? getComputedStyle(fill).transform : "",
          trailExists: Boolean(trail),
          trailTransform: trail ? getComputedStyle(trail).transform : "",
        };
      });

      const usesTransform =
        Boolean(barBefore?.transitionProperty.includes("transform")) &&
        !barBefore?.transitionProperty.includes("width") &&
        barAfter.fillWidthAttr === "" &&
        barAfter.fillTransform !== barBefore?.transform;
      checks.push({
        id: "compositor-only-bar-transition",
        label: "Health bar animates via transform instead of layout width",
        passed: usesTransform,
        detail: `transitionProperty=${barBefore?.transitionProperty}, style.width="${barAfter.fillWidthAttr}"`,
      });

      // 4. Delayed-damage trail exists and lags behind fill immediately after hit
      const parseScaleX = (matrixStr: string): number => {
        const m = /matrix\(([^,]+)/.exec(matrixStr);
        return m ? Number(m[1]) : 1;
      };
      const fillScale = parseScaleX(barAfter.fillTransform);
      const trailScale = parseScaleX(barAfter.trailTransform);
      checks.push({
        id: "delayed-damage-trail",
        label: "Delayed damage trail element lags behind instant HP drop",
        passed: barAfter.trailExists && trailScale > fillScale + 0.01,
        detail: `trailExists=${barAfter.trailExists}, fillScale=${fillScale.toFixed(3)}, trailScale=${trailScale.toFixed(3)}`,
      });

      // 5. Reduced-motion guard
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(() => {
        const w = window as unknown as { __takeDamage?: (n: number) => void };
        w.__takeDamage?.(50);
      });
      const shakeAnim = await page.evaluate(() => {
        const overlay = document.getElementById("hud-overlay");
        return overlay ? getComputedStyle(overlay).animationName : "";
      });
      const hasReducedMotionCss = /prefers-reduced-motion/i.test(html);
      checks.push({
        id: "reduced-motion-guard",
        label: "Respects prefers-reduced-motion: reduce",
        passed: hasReducedMotionCss && (shakeAnim === "none" || shakeAnim === ""),
        detail: `hasMediaQuery=${hasReducedMotionCss}, computedAnimationName=${shakeAnim}`,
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
  await runGraderCli("action-rpg-hud", import.meta.url, grade);
}
