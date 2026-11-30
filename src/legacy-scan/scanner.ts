import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import type {
  LegacyFinding,
  LegacyScanOptions,
  LegacyScanResult,
} from "../core/types.ts";
import { LEGACY_RULES } from "./rules/index.ts";
import type { LegacyRule, ScanFile } from "./types.ts";

const DEFAULT_IGNORE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  ".svelte-kit",
  ".next",
  "coverage",
  "skills",
]);

const SCANNABLE_EXTENSIONS = new Set(
  LEGACY_RULES.flatMap((rule) => rule.extensions)
);

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function toPosixPath(p: string): string {
  return p.replaceAll("\\", "/");
}

function collectFiles(
  rootPath: string,
  ignoreDirs: Set<string>
): ScanFile[] {
  const resolvedRoot = resolve(rootPath);
  if (!existsSync(resolvedRoot)) {
    throw new Error(`Scan target does not exist: ${resolvedRoot}`);
  }

  const rootStat = statSync(resolvedRoot);
  const filePaths: string[] = [];

  if (rootStat.isFile()) {
    filePaths.push(resolvedRoot);
  } else if (rootStat.isDirectory()) {
    const walk = (dir: string): void => {
      const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (ignoreDirs.has(entry.name)) continue;
          walk(resolve(dir, entry.name));
        } else if (entry.isFile()) {
          const full = resolve(dir, entry.name);
          const ext = extname(entry.name).toLowerCase();
          if (SCANNABLE_EXTENSIONS.has(ext)) {
            filePaths.push(full);
          }
        }
      }
    };
    walk(resolvedRoot);
  }

  const scanFiles: ScanFile[] = [];
  for (const filePath of filePaths) {
    const stat = statSync(filePath);
    if (stat.size > MAX_FILE_BYTES) continue;
    const ext = extname(filePath).toLowerCase();
    if (!SCANNABLE_EXTENSIONS.has(ext)) continue;

    const content = readFileSync(filePath, "utf8");
    const relPath =
      rootStat.isFile()
        ? toPosixPath(relative(resolve(resolvedRoot, ".."), filePath))
        : toPosixPath(relative(resolvedRoot, filePath));

    scanFiles.push({
      path: filePath,
      relPath: relPath || filePath,
      ext,
      content,
      lines: content.split(/\r?\n/),
    });
  }

  return scanFiles;
}

export function scanFileWithRules(
  file: ScanFile,
  rules: readonly LegacyRule[] = LEGACY_RULES
): LegacyFinding[] {
  const findings: LegacyFinding[] = [];
  for (const rule of rules) {
    if (!rule.extensions.includes(file.ext)) continue;
    findings.push(...rule.scan(file));
  }
  return findings;
}

export function runLegacyScan(
  targetPath: string,
  options: LegacyScanOptions = {}
): LegacyScanResult {
  const resolvedTarget = resolve(targetPath);
  const ignoreDirs = new Set(DEFAULT_IGNORE_DIRS);
  if (options.ignoreDirs) {
    for (const dir of options.ignoreDirs) {
      ignoreDirs.add(dir);
    }
  }

  const selectedRules =
    options.rules && options.rules.length > 0
      ? LEGACY_RULES.filter((r) => options.rules?.includes(r.id))
      : LEGACY_RULES;

  const files = collectFiles(resolvedTarget, ignoreDirs);
  const findings: LegacyFinding[] = [];

  for (const file of files) {
    findings.push(...scanFileWithRules(file, selectedRules));
  }

  findings.sort((a, b) => {
    const fileCmp = a.file.localeCompare(b.file);
    if (fileCmp !== 0) return fileCmp;
    if (a.line !== b.line) return a.line - b.line;
    if (a.column !== b.column) return a.column - b.column;
    return a.ruleId.localeCompare(b.ruleId);
  });

  let error = 0;
  let warn = 0;
  let info = 0;
  for (const f of findings) {
    if (f.severity === "error") error++;
    else if (f.severity === "warn") warn++;
    else info++;
  }

  return {
    targetPath: resolvedTarget,
    filesScanned: files.length,
    findings,
    summary: {
      error,
      warn,
      info,
      total: findings.length,
    },
  };
}

export function formatLegacyScanReport(result: LegacyScanResult): string {
  const lines: string[] = [
    `Modern Game UI Legacy Scan: ${result.targetPath}`,
    `Files scanned: ${result.filesScanned} | Findings: ${result.summary.total} (${result.summary.error} error, ${result.summary.warn} warn, ${result.summary.info} info)`,
  ];

  if (result.findings.length === 0) {
    lines.push("No legacy Game UI anti-patterns detected.");
    return lines.join("\n");
  }

  for (const f of result.findings) {
    lines.push("");
    lines.push(
      `[${f.severity.toUpperCase()}] ${f.ruleId} (${f.file}:${f.line}:${f.column}) -> guide: ${f.guideId}`
    );
    lines.push(`  ${f.message}`);
    if (f.evidence) {
      lines.push(`  evidence: ${f.evidence}`);
    }
    lines.push(`  keepWhen: ${f.keepWhen}`);
    lines.push(`  dropWhen: ${f.dropWhen}`);
  }

  return lines.join("\n");
}
