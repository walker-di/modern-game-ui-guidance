import type { RuntimeTarget } from "./mguirc.ts";

export type GuideCategory =
  | "hud"
  | "input-navigation"
  | "layout-scaling"
  | "menus-flows"
  | "motion-juice"
  | "accessibility";

export const GUIDE_CATEGORIES: readonly GuideCategory[] = [
  "hud",
  "input-navigation",
  "layout-scaling",
  "menus-flows",
  "motion-juice",
  "accessibility",
];

export type GuideTarget = RuntimeTarget | "godot" | "unity" | "unreal";

export const GUIDE_TARGETS: readonly GuideTarget[] = [
  "web-dom",
  "web-canvas",
  "engine-agnostic",
  "godot",
  "unity",
  "unreal",
];

export interface GuideFrontmatter {
  id: string;
  title: string;
  category: GuideCategory;
  description: string;
  targets: GuideTarget[];
  tags: string[];
  xagRefs: string[];
}

export interface GuideRecord extends GuideFrontmatter {
  kind: "discipline" | "use-case";
  path: string;
  hasDemo: boolean;
  demoPath?: string;
}

export interface GuideChunk {
  chunkId: string;
  guideId: string;
  category: GuideCategory;
  title: string;
  heading: string;
  description: string;
  targets: GuideTarget[];
  tags: string[];
  xagRefs: string[];
  text: string;
  tokenCount: number;
}

export interface SearchHit {
  guideId: string;
  title: string;
  category: GuideCategory;
  description: string;
  targets: GuideTarget[];
  tags: string[];
  xagRefs: string[];
  score: number;
  bm25Rank?: number;
  vectorRank?: number;
  matchedHeading: string;
  snippet: string;
}

export type LegacyRuleSeverity = "error" | "warn" | "info";

export interface LegacyFinding {
  ruleId: string;
  severity: LegacyRuleSeverity;
  guideId: string;
  file: string;
  line: number;
  column: number;
  message: string;
  evidence: string;
  keepWhen: string;
  dropWhen: string;
}

export interface LegacyScanOptions {
  json?: boolean;
  rules?: string[];
  ignoreDirs?: string[];
}

export interface LegacyScanResult {
  targetPath: string;
  filesScanned: number;
  findings: LegacyFinding[];
  summary: {
    error: number;
    warn: number;
    info: number;
    total: number;
  };
}
