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
    "typewriter-dialogue",
    artifactPath,
    async ({ page, context, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];
      await page.waitForTimeout(100);

      // 1. Space while typing completes current line without skipping to next node
      await page.keyboard.press("Space");
      await page.waitForTimeout(30);
      const line1Complete = await page.evaluate(() => {
        const w = window as unknown as { __revealedText?: () => string };
        const txt = w.__revealedText
          ? w.__revealedText()
          : document.getElementById("dialogue-text")?.textContent?.trim() ?? "";
        return {
          txt,
          hasEnd: txt.includes("aligns the prism array."),
          skipped: txt.includes("Second line"),
        };
      });
      checks.push({
        id: "skip-to-complete-not-skip-line",
        label: "First Space press completes current line instead of skipping",
        passed: line1Complete.hasEnd && !line1Complete.skipped,
        detail: `hasEnd=${line1Complete.hasEnd}, text="${line1Complete.txt.slice(0, 60)}"`,
      });

      // 2. Second Space reveals branching choices
      await page.keyboard.press("Space");
      await page.waitForTimeout(30);
      const choiceCount = await page.locator("#choices-panel .choice-btn").count();
      const choicesVisible =
        choiceCount >= 2 &&
        (await page.locator("#choices-panel").isVisible().catch(() => false));
      checks.push({
        id: "second-press-advances-to-choices",
        label: "Second Space press reveals branching choices",
        passed: choicesVisible,
        detail: `choiceCount=${choiceCount}, visible=${choicesVisible}`,
      });

      // 3. ArrowDown + Enter selects branch 2
      if (choicesVisible) {
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await page.waitForTimeout(40);
      }
      const branchNode = await page.evaluate(
        () => document.getElementById("line-id")?.textContent?.trim() ?? ""
      );
      checks.push({
        id: "branching-choice-keyboard-nav",
        label: "ArrowDown + Enter activates second dialogue branch",
        passed: /guardian/i.test(branchNode),
        detail: `lineId="${branchNode}"`,
      });

      // 4. Dynamic glyph prompt
      let glyphSwapped = false;
      const devBtn = page.locator("#toggle-device-btn");
      if ((await devBtn.count()) > 0) {
        const before = await page.locator("#advance-prompt").textContent();
        await devBtn.click();
        const after = await page.locator("#advance-prompt").textContent();
        glyphSwapped = before !== after && Boolean(after?.includes("(A)"));
      }
      checks.push({
        id: "dynamic-glyph-prompt",
        label: "Prompt dynamically swaps keyboard/gamepad glyphs",
        passed: glyphSwapped,
        detail: `glyphSwapped=${glyphSwapped}`,
      });

      // 5. Reduced-motion instant reveal in fresh reduced-motion page
      const rmPage = await context.newPage();
      await rmPage.emulateMedia({ reducedMotion: "reduce" });
      await rmPage.goto(page.url(), { waitUntil: "domcontentloaded" });
      await rmPage.waitForTimeout(40);
      const rmFull = await rmPage.evaluate(() => {
        const w = window as unknown as { __revealedText?: () => string };
        const txt = w.__revealedText
          ? w.__revealedText()
          : document.getElementById("dialogue-text")?.textContent?.trim() ?? "";
        return txt.includes("aligns the prism array.");
      });
      await rmPage.close();
      checks.push({
        id: "reduced-motion-instant-reveal",
        label: "Reveals full dialogue instantly under prefers-reduced-motion",
        passed: rmFull,
        detail: `instantFullReveal=${rmFull}`,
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
  await runGraderCli("typewriter-dialogue", import.meta.url, grade);
}
