import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import type { TaskGradeResult } from "./shared/grader-harness.ts";

import { grade as gradeActionRpgHud } from "./action-rpg-hud/grader.ts";
import { grade as gradeColorblindMinimap } from "./colorblind-minimap/grader.ts";
import { grade as gradeDirectionalSubtitles } from "./directional-subtitles/grader.ts";
import { grade as gradeGamepadInventoryGrid } from "./gamepad-inventory-grid/grader.ts";
import { grade as gradeKeybindRemapper } from "./keybind-remapper/grader.ts";
import { grade as gradeMobileTouchHud } from "./mobile-touch-hud/grader.ts";
import { grade as gradeOffscreenObjectiveMarker } from "./offscreen-objective-marker/grader.ts";
import { grade as gradePauseSettingsRevert } from "./pause-settings-revert/grader.ts";
import { grade as gradeRadialWeaponWheel } from "./radial-weapon-wheel/grader.ts";
import { grade as gradeTypewriterDialogue } from "./typewriter-dialogue/grader.ts";

interface TaskRunnerEntry {
  id: string;
  grade: (
    artifactPath: string,
    browser?: import("playwright").Browser
  ) => Promise<TaskGradeResult>;
}

const TASKS: readonly TaskRunnerEntry[] = [
  { id: "action-rpg-hud", grade: gradeActionRpgHud },
  { id: "gamepad-inventory-grid", grade: gradeGamepadInventoryGrid },
  { id: "radial-weapon-wheel", grade: gradeRadialWeaponWheel },
  { id: "pause-settings-revert", grade: gradePauseSettingsRevert },
  { id: "typewriter-dialogue", grade: gradeTypewriterDialogue },
  { id: "mobile-touch-hud", grade: gradeMobileTouchHud },
  { id: "offscreen-objective-marker", grade: gradeOffscreenObjectiveMarker },
  { id: "keybind-remapper", grade: gradeKeybindRemapper },
  { id: "directional-subtitles", grade: gradeDirectionalSubtitles },
  { id: "colorblind-minimap", grade: gradeColorblindMinimap },
];

interface CliSearchHit {
  guideId: string;
  title: string;
  category: string;
  score: number;
}

interface CliSearchJson {
  query: string;
  elapsedMs: number;
  hits: CliSearchHit[];
}

interface ParsedTaskSpec {
  title: string;
  searchQuery: string;
  targetGuides: string[];
}

function parseTaskMd(taskMdPath: string): ParsedTaskSpec {
  const raw = readFileSync(taskMdPath, "utf8");
  const titleMatch = /^#\s+(.+)$/m.exec(raw);
  const queryMatch = /##\s+Search Query\s*\n+`([^`]+)`/i.exec(raw);
  const targetsSection = /##\s+Target Guides\s*\n+([\s\S]*?)(?:\n##|\n*$)/i.exec(raw);
  const targetGuides: string[] = [];
  if (targetsSection?.[1]) {
    const bulletRe = /-\s+`([^`]+)`/g;
    let m: RegExpExecArray | null;
    while ((m = bulletRe.exec(targetsSection[1])) !== null) {
      if (m[1]) targetGuides.push(m[1]);
    }
  }
  return {
    title: titleMatch?.[1]?.replace(/^Benchmark Task:\s*/i, "").trim() ?? "",
    searchQuery: queryMatch?.[1]?.trim() ?? "",
    targetGuides,
  };
}

function computeLineDiffStats(before: string, after: string): {
  beforeLines: number;
  afterLines: number;
  addedLines: number;
  removedLines: number;
} {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const setA = new Set(a.map((l) => l.trim()).filter(Boolean));
  const setB = new Set(b.map((l) => l.trim()).filter(Boolean));
  let added = 0;
  let removed = 0;
  for (const line of setB) {
    if (!setA.has(line)) added++;
  }
  for (const line of setA) {
    if (!setB.has(line)) removed++;
  }
  return {
    beforeLines: a.length,
    afterLines: b.length,
    addedLines: added,
    removedLines: removed,
  };
}

const EVALS_DIR = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(EVALS_DIR, "..");
const CLI_PATH = resolve(
  REPO_ROOT,
  "skills/modern-game-ui-guidance/modern-game-ui.mjs"
);

if (!existsSync(CLI_PATH)) {
  throw new Error(
    `Built CLI not found at ${CLI_PATH}. Run "pnpm build" first.`
  );
}

const browser = await chromium.launch({ headless: true });
const chromiumVersion = browser.version();
const startedAt = new Date().toISOString();

const taskResults = [];
const sandboxAssets: Record<
  string,
  { baselineHtml: string; guidedHtml: string }
> = {};

try {
  for (const task of TASKS) {
    const taskDir = resolve(EVALS_DIR, task.id);
    const spec = parseTaskMd(resolve(taskDir, "task.md"));
    const negPath = resolve(taskDir, "negative-demo.html");
    const demoPath = resolve(taskDir, "demo.html");

    // 1. Run built CLI search + retrieve
    const searchStdout = execFileSync(
      process.execPath,
      [CLI_PATH, "search", spec.searchQuery, "--limit", "8", "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" }
    );
    const searchJson = JSON.parse(searchStdout) as CliSearchJson;
    const hitIds = searchJson.hits.map((h) => h.guideId);
    const matchedTargets = spec.targetGuides.filter((g) => hitIds.includes(g));
    const recallAt8 =
      spec.targetGuides.length > 0
        ? matchedTargets.length / spec.targetGuides.length
        : 1;

    const topIds = hitIds.slice(0, 3).join(",");
    const retrieveStdout = execFileSync(
      process.execPath,
      [CLI_PATH, "retrieve", topIds, "--no-spill", "--json"],
      { cwd: REPO_ROOT, encoding: "utf8" }
    );
    const retrieveBytes = Buffer.byteLength(retrieveStdout, "utf8");

    // 2. Grade unguided baseline (negative-demo.html) vs CLI-guided (demo.html)
    const baseline = await task.grade(negPath, browser);
    const guided = await task.grade(demoPath, browser);

    const negHtml = readFileSync(negPath, "utf8");
    const demoHtml = readFileSync(demoPath, "utf8");
    sandboxAssets[task.id] = {
      baselineHtml: negHtml,
      guidedHtml: demoHtml,
    };

    taskResults.push({
      id: task.id,
      title: spec.title,
      searchQuery: spec.searchQuery,
      targetGuides: spec.targetGuides,
      cliGuidance: {
        searchElapsedMs: searchJson.elapsedMs,
        topHits: searchJson.hits.slice(0, 5).map((h) => ({
          guideId: h.guideId,
          category: h.category,
          score: h.score,
        })),
        recallAt8: Number(recallAt8.toFixed(4)),
        retrievedGuideIds: hitIds.slice(0, 3),
        retrievedBytes: retrieveBytes,
      },
      baseline: {
        artifact: `evals/${task.id}/negative-demo.html`,
        passedChecks: baseline.passedChecks,
        totalChecks: baseline.totalChecks,
        passRate: Number(baseline.passRate.toFixed(4)),
        allPassed: baseline.allPassed,
        durationMs: baseline.durationMs,
        legacyScan: baseline.legacyScan,
        checks: baseline.checks,
      },
      guided: {
        artifact: `evals/${task.id}/demo.html`,
        passedChecks: guided.passedChecks,
        totalChecks: guided.totalChecks,
        passRate: Number(guided.passRate.toFixed(4)),
        allPassed: guided.allPassed,
        durationMs: guided.durationMs,
        legacyScan: guided.legacyScan,
        checks: guided.checks,
      },
      delta: {
        checkPassRateGain: Number(
          (guided.passRate - baseline.passRate).toFixed(4)
        ),
        legacyFindingsFixed:
          baseline.legacyScan.total - guided.legacyScan.total,
        ...computeLineDiffStats(negHtml, demoHtml),
      },
    });
  }
} finally {
  await browser.close();
}

const totalChecks = taskResults.reduce((s, t) => s + t.guided.totalChecks, 0);
const baselinePassedChecks = taskResults.reduce(
  (s, t) => s + t.baseline.passedChecks,
  0
);
const guidedPassedChecks = taskResults.reduce(
  (s, t) => s + t.guided.passedChecks,
  0
);
const baselineTasksPassed = taskResults.filter(
  (t) => t.baseline.allPassed
).length;
const guidedTasksPassed = taskResults.filter((t) => t.guided.allPassed).length;
const baselineTotalFindings = taskResults.reduce(
  (s, t) => s + t.baseline.legacyScan.total,
  0
);
const guidedTotalFindings = taskResults.reduce(
  (s, t) => s + t.guided.legacyScan.total,
  0
);
const avgSearchMs =
  taskResults.reduce((s, t) => s + t.cliGuidance.searchElapsedMs, 0) /
  taskResults.length;
const avgRecallAt8 =
  taskResults.reduce((s, t) => s + t.cliGuidance.recallAt8, 0) /
  taskResults.length;

const resultsPayload = {
  schemaVersion: "1.0.0",
  generatedAt: startedAt,
  environment: {
    nodeVersion: process.version,
    platform: `${process.platform}-${process.arch}`,
    chromiumVersion,
    cliBundle: "skills/modern-game-ui-guidance/modern-game-ui.mjs",
  },
  summary: {
    totalTasks: taskResults.length,
    totalChecks,
    baseline: {
      tasksPassed: baselineTasksPassed,
      taskPassRate: Number((baselineTasksPassed / taskResults.length).toFixed(4)),
      checksPassed: baselinePassedChecks,
      checkPassRate: Number((baselinePassedChecks / totalChecks).toFixed(4)),
      legacyScanTotalFindings: baselineTotalFindings,
      legacyScanErrors: taskResults.reduce(
        (s, t) => s + t.baseline.legacyScan.error,
        0
      ),
      legacyScanWarns: taskResults.reduce(
        (s, t) => s + t.baseline.legacyScan.warn,
        0
      ),
    },
    guided: {
      tasksPassed: guidedTasksPassed,
      taskPassRate: Number((guidedTasksPassed / taskResults.length).toFixed(4)),
      checksPassed: guidedPassedChecks,
      checkPassRate: Number((guidedPassedChecks / totalChecks).toFixed(4)),
      legacyScanTotalFindings: guidedTotalFindings,
      legacyScanErrors: taskResults.reduce(
        (s, t) => s + t.guided.legacyScan.error,
        0
      ),
      legacyScanWarns: taskResults.reduce(
        (s, t) => s + t.guided.legacyScan.warn,
        0
      ),
    },
    cli: {
      avgSearchElapsedMs: Number(avgSearchMs.toFixed(2)),
      avgTargetRecallAt8: Number(avgRecallAt8.toFixed(4)),
    },
  },
  tasks: taskResults,
};

const resultsPath = resolve(EVALS_DIR, "results.json");
writeFileSync(resultsPath, `${JSON.stringify(resultsPayload, null, 2)}\n`, "utf8");

// Sync static dashboard bundle for GitHub Pages / offline file:// viewing
const dashboardDataDir = resolve(REPO_ROOT, "dashboard/data");
mkdirSync(dashboardDataDir, { recursive: true });
writeFileSync(
  resolve(dashboardDataDir, "sandboxes.json"),
  `${JSON.stringify(sandboxAssets)}\n`,
  "utf8"
);
writeFileSync(
  resolve(dashboardDataDir, "eval-fallback.js"),
  `window.__MGUI_EVAL_RESULTS__ = ${JSON.stringify(resultsPayload)};\nwindow.__MGUI_SANDBOXES__ = ${JSON.stringify(sandboxAssets)};\n`,
  "utf8"
);

console.log(
  `Measured A/B Evals complete: Baseline ${baselinePassedChecks}/${totalChecks} (${Math.round((baselinePassedChecks / totalChecks) * 100)}%, ${baselineTasksPassed}/10 tasks) vs CLI-Guided ${guidedPassedChecks}/${totalChecks} (${Math.round((guidedPassedChecks / totalChecks) * 100)}%, ${guidedTasksPassed}/10 tasks) | Avg CLI search ${avgSearchMs.toFixed(1)}ms | Legacy findings ${baselineTotalFindings} -> ${guidedTotalFindings}`
);
