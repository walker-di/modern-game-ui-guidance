import type {
  LegacyFinding,
  LegacyRuleSeverity,
  LegacyScanOptions,
  LegacyScanResult,
} from "../core/types.ts";

export interface ScanFile {
  /** Absolute or resolved path on disk */
  path: string;
  /** Path relative to the scan target root (POSIX-style) */
  relPath: string;
  /** Lowercase file extension including leading dot, e.g. ".html" */
  ext: string;
  /** Raw UTF-8 file contents */
  content: string;
  /** 1-indexed split lines (lines[0] is line 1) */
  lines: string[];
}

export interface LegacyRule {
  id: string;
  severity: LegacyRuleSeverity;
  guideId: string;
  title: string;
  keepWhen: string;
  dropWhen: string;
  extensions: readonly string[];
  scan: (file: ScanFile) => LegacyFinding[];
}

export type {
  LegacyFinding,
  LegacyRuleSeverity,
  LegacyScanOptions,
  LegacyScanResult,
};
