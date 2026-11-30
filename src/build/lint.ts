import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getPackageRoot, loadAllGuides } from "./guide-loader.ts";

const MANIFEST_PATHS = [
  "package.json",
  "plugin.json",
  ".claude-plugin/plugin.json",
  ".claude-plugin/marketplace.json",
  ".codex-plugin/plugin.json",
  ".cursor-plugin/plugin.json",
  ".github/plugin/plugin.json",
  ".grok-plugin/marketplace.json",
  ".agents/plugins/marketplace.json",
  "gemini-extension.json",
  "kimi.plugin.json",
];

const REQUIRED_SECTIONS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "The Problem", pattern: /the\s+problem/i },
  { label: "The Modern Pattern", pattern: /the\s+modern\s+pattern/i },
  { label: "Implementation", pattern: /implementation/i },
  {
    label: "Input & Accessibility Parity",
    pattern: /input\s*(?:&|and)\s*accessibility\s+parity/i,
  },
  { label: "Engine Adapter Notes", pattern: /engine\s+adapter\s+notes/i },
  {
    label: "Target / Fallback Policy",
    pattern: /target\s*\/\s*fallback\s+policy/i,
  },
];

export function runLint(rootDir: string = getPackageRoot(import.meta.url)): {
  errors: string[];
  guidesChecked: number;
  manifestsChecked: number;
} {
  const errors: string[] = [];
  let manifestsChecked = 0;

  for (const rel of MANIFEST_PATHS) {
    const abs = join(rootDir, rel);
    if (!existsSync(abs)) {
      errors.push(`Missing required manifest: ${rel}`);
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(abs, "utf8")) as Record<
        string,
        unknown
      >;
      if (!parsed.name) {
        errors.push(`Manifest ${rel} missing "name"`);
      }
      manifestsChecked += 1;
    } catch (err) {
      errors.push(
        `Invalid JSON in ${rel}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const policyPath = join(
    rootDir,
    "policies",
    "modern-game-ui-guidance.toml"
  );
  if (!existsSync(policyPath)) {
    errors.push("Missing policies/modern-game-ui-guidance.toml");
  }

  const skillMd = join(
    rootDir,
    "skills",
    "modern-game-ui-guidance",
    "SKILL.md"
  );
  if (!existsSync(skillMd)) {
    errors.push("Missing skills/modern-game-ui-guidance/SKILL.md");
  }

  let guidesChecked = 0;
  try {
    const guides = loadAllGuides(join(rootDir, "guides"));
    guidesChecked = guides.length;
    for (const guide of guides) {
      for (const section of REQUIRED_SECTIONS) {
        if (!section.pattern.test(guide.body)) {
          errors.push(
            `${guide.record.path}: missing required section "${section.label}"`
          );
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  return { errors, guidesChecked, manifestsChecked };
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const result = runLint();
  if (result.errors.length > 0) {
    for (const err of result.errors) {
      console.error(`LINT ERROR: ${err}`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      `Lint passed: ${result.manifestsChecked} manifests, ${result.guidesChecked} guides.`
    );
  }
}
