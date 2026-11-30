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
    "pause-settings-revert",
    artifactPath,
    async ({ page, legacyScan }): Promise<CheckResult[]> => {
      const checks: CheckResult[] = [];

      await page.click("#pause-btn");
      await page.waitForTimeout(50);

      // 1. Pause freezes background sim tick
      const tickA = await page.evaluate(() =>
        Number(document.getElementById("sim-tick")?.textContent ?? "0")
      );
      await page.waitForTimeout(160);
      const tickB = await page.evaluate(() =>
        Number(document.getElementById("sim-tick")?.textContent ?? "0")
      );
      checks.push({
        id: "pause-freezes-sim",
        label: "Opening pause freezes background simulation ticks",
        passed: tickA === tickB,
        detail: `tickA=${tickA}, tickB=${tickB}`,
      });

      // 2. Modal aria-modal="true" + inert background
      const modalAttrs = await page.evaluate(() => {
        const modal = document.getElementById("pause-modal");
        const stage = document.getElementById("game-stage") as HTMLElement | null;
        return {
          ariaModal: modal?.getAttribute("aria-modal") ?? "",
          role: modal?.getAttribute("role") ?? "",
          stageInert: Boolean(stage?.inert),
        };
      });
      checks.push({
        id: "modal-aria-and-inert",
        label: "Pause modal sets aria-modal=true and background inert",
        passed:
          modalAttrs.ariaModal === "true" &&
          modalAttrs.role === "dialog" &&
          modalAttrs.stageInert,
        detail: `role=${modalAttrs.role}, aria-modal=${modalAttrs.ariaModal}, stage.inert=${modalAttrs.stageInert}`,
      });

      // 3. Focus trap inside modal & Escape restore
      let escapedModal = false;
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate(() => {
          const modal = document.getElementById("pause-modal");
          return Boolean(modal && modal.contains(document.activeElement));
        });
        if (!inside) escapedModal = true;
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(40);
      const restoredToPauseBtn = await page.evaluate(() => {
        const modal = document.getElementById("pause-modal");
        const hidden =
          modal?.hidden ||
          document.getElementById("pause-backdrop")?.hasAttribute("hidden");
        return Boolean(hidden) && document.activeElement?.id === "pause-btn";
      });
      checks.push({
        id: "focus-trap-and-restore",
        label: "Tab stays trapped in pause modal and Escape restores focus",
        passed: !escapedModal && restoredToPauseBtn,
        detail: `escapedModal=${escapedModal}, restoredToPauseBtn=${restoredToPauseBtn}`,
      });

      // Re-open pause to test settings revert timer (if Escape closed it)
      const isModalVisible = await page.locator("#pause-modal").isVisible();
      if (!isModalVisible) {
        await page.click("#pause-btn");
        await page.waitForTimeout(30);
      }
      await page.selectOption("#resolution-select", "4k");
      await page.waitForTimeout(40);

      // 4. Revert timer activates with tabular-nums
      const revertState = await page.evaluate(() => {
        const banner = document.getElementById("revert-banner");
        const countdown = document.getElementById("revert-countdown");
        const fvn = countdown ? getComputedStyle(countdown).fontVariantNumeric : "";
        return {
          bannerVisible: Boolean(banner && !banner.hidden),
          countdownText: countdown?.textContent?.trim() ?? "",
          tabular: fvn.includes("tabular-nums"),
        };
      });
      checks.push({
        id: "revert-timer-activates",
        label: "Risky resolution change shows tabular-nums revert countdown",
        passed:
          revertState.bannerVisible &&
          Number(revertState.countdownText) > 0 &&
          revertState.tabular,
        detail: `visible=${revertState.bannerVisible}, countdown=${revertState.countdownText}, tabular=${revertState.tabular}`,
      });

      // 5. Revert restores previous resolution
      const revertBtn = page.locator("#revert-settings-btn");
      let revertedPreset = "";
      if ((await revertBtn.count()) > 0 && (await revertBtn.isVisible())) {
        await revertBtn.click();
        revertedPreset = await page.evaluate(
          () => document.getElementById("active-preset")?.textContent?.trim() ?? ""
        );
      } else {
        revertedPreset = await page.evaluate(
          () => document.getElementById("active-preset")?.textContent?.trim() ?? ""
        );
      }
      checks.push({
        id: "revert-restores-previous",
        label: "Revert restores previous committed setting",
        passed: revertedPreset === "1080p",
        detail: `active-preset after revert="${revertedPreset}"`,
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
  await runGraderCli("pause-settings-revert", import.meta.url, grade);
}
