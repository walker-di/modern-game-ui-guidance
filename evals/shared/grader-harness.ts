import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { runLegacyScan } from "../../src/legacy-scan/index.ts";
import type { LegacyScanResult } from "../../src/core/types.ts";

export interface CheckResult {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface TaskGradeResult {
  task: string;
  artifactPath: string;
  passedChecks: number;
  totalChecks: number;
  passRate: number;
  allPassed: boolean;
  checks: CheckResult[];
  legacyScan: {
    error: number;
    warn: number;
    total: number;
    ruleIds: string[];
  };
  durationMs: number;
}

export interface GraderContext {
  page: Page;
  context: BrowserContext;
  html: string;
  artifactPath: string;
  legacyScan: LegacyScanResult;
}

export type TaskCheckFn = (ctx: GraderContext) => Promise<CheckResult[]>;

export interface GraderPageOptions {
  viewport?: { width: number; height: number };
  deviceScaleFactor?: number;
  reducedMotion?: "reduce" | "no-preference";
  hasTouch?: boolean;
}

export async function runTaskGrader(
  task: string,
  artifactPath: string,
  runChecks: TaskCheckFn,
  options: {
    browser?: Browser;
    pageOptions?: GraderPageOptions;
  } = {}
): Promise<TaskGradeResult> {
  const start = performance.now();
  const absPath = resolve(artifactPath);
  if (!existsSync(absPath)) {
    throw new Error(`Artifact not found: ${absPath}`);
  }

  const html = readFileSync(absPath, "utf8");
  const legacyScan = runLegacyScan(absPath);

  const ownsBrowser = !options.browser;
  const browser =
    options.browser ??
    (await chromium.launch({
      headless: true,
    }));

  const context = await browser.newContext({
    viewport: options.pageOptions?.viewport ?? { width: 1280, height: 720 },
    deviceScaleFactor: options.pageOptions?.deviceScaleFactor ?? 1,
    reducedMotion: options.pageOptions?.reducedMotion ?? "no-preference",
    hasTouch: options.pageOptions?.hasTouch ?? false,
  });

  try {
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    await page.goto(pathToFileURL(absPath).href, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(60);

    const checks = await runChecks({
      page,
      context,
      html,
      artifactPath: absPath,
      legacyScan,
    });

    if (consoleErrors.length > 0) {
      checks.push({
        id: "runtime-no-pageerror",
        label: "Zero uncaught page errors",
        passed: false,
        detail: consoleErrors.join("; "),
      });
    }

    const passedChecks = checks.filter((c) => c.passed).length;
    const totalChecks = checks.length;
    const passRate = totalChecks > 0 ? passedChecks / totalChecks : 0;

    return {
      task,
      artifactPath: absPath,
      passedChecks,
      totalChecks,
      passRate,
      allPassed: passedChecks === totalChecks,
      checks,
      legacyScan: {
        error: legacyScan.summary.error,
        warn: legacyScan.summary.warn,
        total: legacyScan.summary.total,
        ruleIds: legacyScan.findings.map((f) => f.ruleId),
      },
      durationMs: Math.round(performance.now() - start),
    };
  } finally {
    await context.close();
    if (ownsBrowser) {
      await browser.close();
    }
  }
}

export function relativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = rgb;
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(
  fg: [number, number, number],
  bg: [number, number, number]
): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function parseCssColor(colorStr: string): {
  rgb: [number, number, number];
  alpha: number;
} {
  const m =
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(
      colorStr
    );
  if (!m) {
    return { rgb: [0, 0, 0], alpha: 1 };
  }
  return {
    rgb: [Number(m[1]), Number(m[2]), Number(m[3])],
    alpha: m[4] !== undefined ? Number(m[4]) : 1,
  };
}

export async function runGraderCli(
  task: string,
  metaUrl: string,
  gradeFn: (artifactPath: string, browser?: Browser) => Promise<TaskGradeResult>
): Promise<void> {
  const args = process.argv.slice(2);
  const wantJson = args.includes("--json");
  const explicitTarget = args.find((a) => !a.startsWith("--"));
  const taskDir = dirname(fileURLToPath(metaUrl));

  const browser = await chromium.launch({ headless: true });
  try {
    if (explicitTarget) {
      const result = await gradeFn(resolve(explicitTarget), browser);
      if (wantJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        printGradeResult(result);
      }
      process.exitCode = result.allPassed ? 0 : 1;
      return;
    }

    const demoPath = resolve(taskDir, "demo.html");
    const negPath = resolve(taskDir, "negative-demo.html");
    const demoRes = await gradeFn(demoPath, browser);
    const negRes = await gradeFn(negPath, browser);

    if (wantJson) {
      console.log(JSON.stringify({ demo: demoRes, negativeDemo: negRes }, null, 2));
    } else {
      printGradeResult(demoRes);
      printGradeResult(negRes);
    }

    const valid = demoRes.allPassed && !negRes.allPassed;
    process.exitCode = valid ? 0 : 1;
  } finally {
    await browser.close();
  }
}

function printGradeResult(r: TaskGradeResult): void {
  const status = r.allPassed ? "PASS" : "FAIL";
  console.log(
    `[${status}] ${r.task} (${r.artifactPath.split("/").pop()}) — ${r.passedChecks}/${r.totalChecks} checks (${Math.round(r.passRate * 100)}%), legacy-scan: ${r.legacyScan.error} err / ${r.legacyScan.warn} warn`
  );
  for (const c of r.checks) {
    console.log(`  ${c.passed ? "✓" : "✗"} ${c.id}: ${c.detail}`);
  }
}
