export {
  formatLegacyScanReport,
  runLegacyScan,
  scanFileWithRules,
} from "./scanner.ts";
export { LEGACY_RULES } from "./rules/index.ts";
export type {
  LegacyFinding,
  LegacyRule,
  LegacyRuleSeverity,
  LegacyScanOptions,
  LegacyScanResult,
  ScanFile,
} from "./types.ts";
