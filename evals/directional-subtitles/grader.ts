import type { Browser } from "playwright";
import {
  contrastRatio,
  parseCssColor,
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
    "directional-subtitles",
    artifactPath,
    async ({ page, html, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      // 1. Speaker label + directional badge on SFX trigger
      await page.click("#btn-right-sfx");
      await page.waitForTimeout(30);
      const caption = await page.evaluate(() => ({
        dir: document.getElementById("dir-badge")?.textContent?.trim() ?? "",
        speaker: document.getElementById("speaker-tag")?.textContent?.trim() ?? "",
        line: document.getElementById("subtitle-line")?.textContent?.trim() ?? "",
      }));
      const hasDirAndSpeaker =
        /(?:▶|◀|Right|Left)/i.test(caption.dir) && caption.speaker.length > 0;
      checks.push({
        id: "speaker-label-and-direction",
        label: "Caption shows speaker prefix and directional indicator",
        passed: hasDirAndSpeaker,
        detail: `dir="${caption.dir}", speaker="${caption.speaker}"`,
      });

      // 2. Contrast ratio >= 4.5 on subtitle plate
      const styleInfo = await page.evaluate(() => {
        const plate = document.getElementById("subtitle-plate");
        if (!plate) return null;
        const cs = getComputedStyle(plate);
        return {
          color: cs.color,
          bg: cs.backgroundColor,
          fontSize: parseFloat(cs.fontSize),
        };
      });
      const fg = parseCssColor(styleInfo?.color ?? "rgb(255,255,255)");
      const bg = parseCssColor(styleInfo?.bg ?? "rgba(255,255,255,0.1)");
      // Composite semi-transparent plate over light background (220, 230, 200) to test real readability
      const effBg: [number, number, number] = [
        Math.round(bg.rgb[0] * bg.alpha + 220 * (1 - bg.alpha)),
        Math.round(bg.rgb[1] * bg.alpha + 230 * (1 - bg.alpha)),
        Math.round(bg.rgb[2] * bg.alpha + 200 * (1 - bg.alpha)),
      ];
      const cr = contrastRatio(fg.rgb, effBg);
      checks.push({
        id: "contrast-ratio-wcag",
        label: "Subtitle foreground vs backdrop plate contrast >= 4.5:1",
        passed: cr >= 4.5,
        detail: `contrastRatio=${cr.toFixed(2)}:1 (plate alpha=${bg.alpha})`,
      });

      // 3. Font scale controls
      const baseSize = styleInfo?.fontSize ?? 12;
      let scaledSize = baseSize;
      const scaleBtn = page.locator("#btn-scale-150");
      if ((await scaleBtn.count()) > 0) {
        await scaleBtn.click();
        await page.waitForTimeout(20);
        scaledSize = await page.evaluate(() => {
          const plate = document.getElementById("subtitle-plate");
          return plate ? parseFloat(getComputedStyle(plate).fontSize) : 0;
        });
      }
      checks.push({
        id: "font-scale-controls",
        label: "Subtitle font scale control increases font size >= 1.4x",
        passed: scaledSize >= baseSize * 1.4,
        detail: `base=${baseSize}px, scaled=${scaledSize}px`,
      });

      // 4. Opaque backdrop >= 0.85 alpha
      checks.push({
        id: "opaque-backdrop-toggle",
        label: "Subtitle backdrop plate maintains >= 0.85 opacity",
        passed: bg.alpha >= 0.85,
        detail: `plateAlpha=${bg.alpha}`,
      });

      // 5. aria-live and safe-area
      const ariaLive = await page.evaluate(
        () => document.getElementById("subtitle-dock")?.getAttribute("aria-live") ?? ""
      );
      const hasSafeArea = /env\(safe-area-inset-/i.test(html);
      checks.push({
        id: "aria-live-and-safe-area",
        label: "Caption dock uses aria-live=polite and safe-area-inset",
        passed: ariaLive === "polite" && hasSafeArea,
        detail: `aria-live="${ariaLive}", hasSafeArea=${hasSafeArea}`,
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
  await runGraderCli("directional-subtitles", import.meta.url, grade);
}
