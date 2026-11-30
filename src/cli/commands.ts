import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  A11Y_BASELINES,
  DEFAULT_MGUIRC,
  INPUT_DEVICES,
  loadMguiRc,
  RUNTIME_TARGETS,
  saveMguiRc,
  validateMguiRc,
  VIEWPORT_PROFILES,
  type MguiRc,
} from "../core/mguirc.ts";
import {
  GUIDE_CATEGORIES,
  type GuideCategory,
  type GuideRecord,
  type LegacyScanOptions,
  type LegacyScanResult,
} from "../core/types.ts";
import { CHUNKS_GZ_FILE, loadRagIndex } from "../rag/index-io.ts";
import { searchIndex } from "../rag/search.ts";

export const CLI_VERSION = "0.1.0";
export const SPILL_THRESHOLD_BYTES = 9500;

export type LegacyScanRunner = (
  targetPath: string,
  options?: LegacyScanOptions
) => Promise<LegacyScanResult> | LegacyScanResult;

export interface CliRuntimeContext {
  cwd?: string;
  skillsDir?: string;
  homeDir?: string;
  spillDir?: string;
  runLegacyScan?: LegacyScanRunner;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

export function resolveSkillsDir(customDir?: string): string {
  if (customDir) return resolve(customDir);
  const thisDir = dirname(fileURLToPath(import.meta.url));
  const direct = thisDir;
  if (existsSync(join(direct, CHUNKS_GZ_FILE))) {
    return direct;
  }
  const fromSrc = resolve(thisDir, "..", "..", "skills", "modern-game-ui-guidance");
  if (existsSync(join(fromSrc, CHUNKS_GZ_FILE))) {
    return fromSrc;
  }
  const fromRoot = resolve(process.cwd(), "skills", "modern-game-ui-guidance");
  if (existsSync(join(fromRoot, CHUNKS_GZ_FILE))) {
    return fromRoot;
  }
  return fromSrc;
}

export function formatHelp(): string {
  return `modern-game-ui-guidance v${CLI_VERSION}
Offline-first Game UI architecture guidance, hybrid RAG search, and legacy anti-pattern scanner.

Usage:
  modern-game-ui-guidance <command> [options]

Commands:
  search <query>           Hybrid BM25 + int8 vector search across all guides
    --category <cat>       Filter by category (${GUIDE_CATEGORIES.join("|")})
    --limit <n>            Max results (default: 8)
    --json                 Output JSON

  list                     List all available guides
    --category <cat>       Filter by category
    --json                 Output JSON

  retrieve <ids>           Retrieve full markdown for comma/space-separated guide IDs
                           (auto-spills to a temp file when output exceeds ${SPILL_THRESHOLD_BYTES} bytes)
    --no-spill             Always print full output to stdout
    --json                 Output JSON

  legacy-scan [path]       Scan source/HTML/CSS/JS/TS files for 15 Game UI anti-patterns
  audit [path]             Alias for legacy-scan
    --json                 Output structured JSON findings
    --fail-on-error        Exit with code 1 if any error-severity findings are reported

  init                     Create .mguirc in the current directory
    --runtime <val>        ${RUNTIME_TARGETS.join(" | ")}
    --inputs <list>        Comma-separated: ${INPUT_DEVICES.join(",")}
    --viewports <list>     Comma-separated: ${VIEWPORT_PROFILES.join(",")}
    --a11y <val>           ${A11Y_BASELINES.join(" | ")}
    --force                Overwrite existing .mguirc

  install                  Install skill bundle to agent skill directories
    --target <name>        claude | codex | cursor | gemini | agents | all (default: agents)
    --project              Install into project-local directory instead of home
    --dir <path>           Install into explicit directory
    --dry-run              Preview changes without writing

  uninstall                Remove installed skill bundle from target directories
  update                   Refresh installed skill bundles in place

Options:
  -h, --help               Show this help message
  -v, --version            Show version
`;
}

function parseFlagArgs(argv: readonly string[]): {
  positional: string[];
  flags: Map<string, string | boolean>;
} {
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        flags.set(arg.slice(2, eq), arg.slice(eq + 1));
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (
          next !== undefined &&
          !next.startsWith("-") &&
          key !== "json" &&
          key !== "force" &&
          key !== "project" &&
          key !== "dry-run" &&
          key !== "no-spill" &&
          key !== "fail-on-error" &&
          key !== "help" &&
          key !== "version"
        ) {
          flags.set(key, next);
          i += 1;
        } else {
          flags.set(key, true);
        }
      }
    } else if (arg === "-h") {
      flags.set("help", true);
    } else if (arg === "-v") {
      flags.set("version", true);
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function parseCategoryFlag(raw: string | boolean | undefined): GuideCategory | undefined {
  if (typeof raw !== "string") return undefined;
  if (!GUIDE_CATEGORIES.includes(raw as GuideCategory)) {
    throw new Error(
      `Invalid category "${raw}". Expected one of: ${GUIDE_CATEGORIES.join(", ")}`
    );
  }
  return raw as GuideCategory;
}

type InstallTarget = "claude" | "codex" | "cursor" | "gemini" | "agents";
const INSTALL_TARGETS: readonly InstallTarget[] = [
  "claude",
  "codex",
  "cursor",
  "gemini",
  "agents",
];

function resolveInstallDestinations(
  targetFlag: string,
  projectMode: boolean,
  customDir: string | undefined,
  cwd: string,
  homeDir: string
): string[] {
  if (customDir) {
    return [resolve(cwd, customDir)];
  }
  const targets: InstallTarget[] =
    targetFlag === "all"
      ? [...INSTALL_TARGETS]
      : [
          INSTALL_TARGETS.includes(targetFlag as InstallTarget)
            ? (targetFlag as InstallTarget)
            : (() => {
                throw new Error(
                  `Invalid --target "${targetFlag}". Expected claude|codex|cursor|gemini|agents|all`
                );
              })(),
        ];

  const base = projectMode ? cwd : homeDir;
  return targets.map((t) => join(base, `.${t}`, "skills", "modern-game-ui-guidance"));
}

export async function runCli(
  argv: readonly string[],
  ctx: CliRuntimeContext = {}
): Promise<number> {
  const cwd = resolve(ctx.cwd ?? process.cwd());
  const home = resolve(ctx.homeDir ?? homedir());
  const spillDir = resolve(ctx.spillDir ?? tmpdir());
  const out = ctx.stdout ?? ((text: string) => process.stdout.write(text));
  const errOut = ctx.stderr ?? ((text: string) => process.stderr.write(text));

  if (argv.length === 0) {
    out(formatHelp());
    return 0;
  }

  const { positional, flags } = parseFlagArgs(argv);

  if (flags.get("help") && positional.length === 0) {
    out(formatHelp());
    return 0;
  }
  if (flags.get("version") && positional.length === 0) {
    out(`${CLI_VERSION}\n`);
    return 0;
  }

  const cmd = positional[0];
  if (!cmd || flags.get("help")) {
    out(formatHelp());
    return 0;
  }
  if (flags.get("version")) {
    out(`${CLI_VERSION}\n`);
    return 0;
  }

  try {
    switch (cmd) {
      case "search": {
        const query = positional.slice(1).join(" ").trim();
        if (!query) {
          errOut("Usage: modern-game-ui-guidance search <query>\n");
          return 1;
        }
        const category = parseCategoryFlag(flags.get("category"));
        const limitRaw = flags.get("limit");
        const limit =
          typeof limitRaw === "string" ? Math.max(1, Number.parseInt(limitRaw, 10) || 8) : 8;
        const jsonMode = flags.get("json") === true;
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const index = loadRagIndex(skillsDir);
        const { config } = loadMguiRc(cwd);

        const t0 = performance.now();
        const hits = searchIndex(index, query, { limit, category, rc: config });
        const elapsedMs = Number((performance.now() - t0).toFixed(2));

        if (jsonMode) {
          out(`${JSON.stringify({ query, elapsedMs, hits }, null, 2)}\n`);
          return 0;
        }

        if (hits.length === 0) {
          out(`No guides matched "${query}" (${elapsedMs}ms).\n`);
          return 0;
        }

        const lines: string[] = [
          `Found ${hits.length} guide(s) for "${query}" in ${elapsedMs}ms:`,
          "",
        ];
        for (let i = 0; i < hits.length; i += 1) {
          const hit = hits[i]!;
          const xag = hit.xagRefs.length > 0 ? ` | ${hit.xagRefs.join(", ")}` : "";
          lines.push(
            `${i + 1}. [${hit.category}] ${hit.guideId} — ${hit.title} (score: ${hit.score.toFixed(4)}${xag})`
          );
          lines.push(`   Section: ${hit.matchedHeading}`);
          lines.push(`   ${hit.description}`);
        }
        lines.push("");
        lines.push(
          `Next: run \`modern-game-ui-guidance retrieve "${hits.slice(0, 3).map((h) => h.guideId).join(",")}"\``
        );
        out(`${lines.join("\n")}\n`);
        return 0;
      }

      case "list": {
        const category = parseCategoryFlag(flags.get("category"));
        const jsonMode = flags.get("json") === true;
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const index = loadRagIndex(skillsDir);
        const guides = index.meta.guides.filter(
          (g) => !category || g.category === category
        );

        if (jsonMode) {
          out(`${JSON.stringify({ count: guides.length, guides }, null, 2)}\n`);
          return 0;
        }

        const byCategory = new Map<string, GuideRecord[]>();
        for (const guide of guides) {
          const arr = byCategory.get(guide.category) ?? [];
          arr.push(guide);
          byCategory.set(guide.category, arr);
        }

        const lines: string[] = [`Modern Game UI Guides (${guides.length} total):`];
        for (const [cat, items] of byCategory.entries()) {
          lines.push("");
          lines.push(`## ${cat} (${items.length})`);
          for (const g of items) {
            const demoBadge = g.hasDemo ? " [demo]" : "";
            const kindBadge = g.kind === "discipline" ? " (discipline)" : "";
            lines.push(`- ${g.id}${kindBadge}${demoBadge}: ${g.title}`);
            lines.push(`  ${g.description}`);
          }
        }
        out(`${lines.join("\n")}\n`);
        return 0;
      }

      case "retrieve": {
        const rawIds = positional
          .slice(1)
          .flatMap((token) => token.split(","))
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const uniqueIds = [...new Set(rawIds)];

        if (uniqueIds.length === 0) {
          errOut("Usage: modern-game-ui-guidance retrieve <id1,id2,...>\n");
          return 1;
        }

        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const index = loadRagIndex(skillsDir);
        const guideMap = new Map(index.meta.guides.map((g) => [g.id, g]));

        const retrieved: Array<{ record: GuideRecord; content: string }> = [];
        for (const id of uniqueIds) {
          const rec = guideMap.get(id);
          if (!rec) {
            errOut(
              `Unknown guide id "${id}". Run "modern-game-ui-guidance list" to see valid IDs.\n`
            );
            return 1;
          }
          const guidePath = join(skillsDir, "guides", rec.category, rec.id, "guide.md");
          const content = readFileSync(guidePath, "utf8");
          retrieved.push({ record: rec, content });
        }

        const jsonMode = flags.get("json") === true;
        const noSpill = flags.get("no-spill") === true;
        const payload = jsonMode
          ? `${JSON.stringify(
              retrieved.map((r) => ({
                id: r.record.id,
                category: r.record.category,
                title: r.record.title,
                hasDemo: r.record.hasDemo,
                content: r.content,
              })),
              null,
              2
            )}\n`
          : `${retrieved
              .map((r) => `<!-- guide: ${r.record.category}/${r.record.id} -->\n${r.content.trim()}`)
              .join("\n\n---\n\n")}\n`;

        const byteLength = Buffer.byteLength(payload, "utf8");
        if (!noSpill && byteLength > SPILL_THRESHOLD_BYTES) {
          mkdirSync(spillDir, { recursive: true });
          const digest = createHash("sha256")
            .update(uniqueIds.join(","))
            .digest("hex")
            .slice(0, 10);
          const ext = jsonMode ? "json" : "md";
          const spillPath = join(spillDir, `mgui-retrieve-${digest}.${ext}`);
          writeFileSync(spillPath, payload, "utf8");

          const summary = [
            `Retrieved ${retrieved.length} guide(s) (${byteLength} bytes > ${SPILL_THRESHOLD_BYTES} byte stdout limit).`,
            `Full content written to: ${spillPath}`,
            "",
            "Included guides:",
            ...retrieved.map(
              (r) =>
                `- ${r.record.id} (${r.record.category}): ${r.record.title} [${Buffer.byteLength(r.content, "utf8")} bytes]`
            ),
          ].join("\n");
          out(`${summary}\n`);
          return 0;
        }

        out(payload);
        return 0;
      }

      case "legacy-scan":
      case "audit": {
        const targetArg = positional[1] ?? ".";
        const targetPath = resolve(cwd, targetArg);
        if (!existsSync(targetPath)) {
          errOut(`Target path does not exist: ${targetPath}\n`);
          return 1;
        }
        const jsonMode = flags.get("json") === true;
        const failOnError = flags.get("fail-on-error") === true;

        const scanner = ctx.runLegacyScan;
        if (!scanner) {
          errOut("Legacy scanner is not wired into this CLI runtime.\n");
          return 1;
        }
        const result = await scanner(targetPath, { json: jsonMode });

        if (jsonMode) {
          out(`${JSON.stringify(result, null, 2)}\n`);
        } else {
          const lines: string[] = [
            `Legacy Game UI Scan: ${result.targetPath}`,
            `Files scanned: ${result.filesScanned} | Findings: ${result.summary.total} (${result.summary.error} error, ${result.summary.warn} warn, ${result.summary.info} info)`,
          ];
          for (const f of result.findings) {
            lines.push("");
            lines.push(
              `[${f.severity.toUpperCase()}] ${f.ruleId} -> guide:${f.guideId}`
            );
            lines.push(`  ${f.file}:${f.line}:${f.column} — ${f.message}`);
            lines.push(`  keepWhen: ${f.keepWhen}`);
            lines.push(`  dropWhen: ${f.dropWhen}`);
          }
          out(`${lines.join("\n")}\n`);
        }

        if (failOnError && result.summary.error > 0) {
          return 1;
        }
        return 0;
      }

      case "init": {
        const rcPath = join(cwd, ".mguirc");
        const force = flags.get("force") === true;
        if (existsSync(rcPath) && !force) {
          errOut(`.mguirc already exists at ${rcPath}. Pass --force to overwrite.\n`);
          return 1;
        }

        const runtimeFlag = flags.get("runtime");
        const inputsFlag = flags.get("inputs");
        const viewportsFlag = flags.get("viewports");
        const a11yFlag = flags.get("a11y");

        const candidate: MguiRc = validateMguiRc({
          runtime:
            typeof runtimeFlag === "string" ? runtimeFlag : DEFAULT_MGUIRC.runtime,
          inputs:
            typeof inputsFlag === "string"
              ? inputsFlag.split(",").map((s) => s.trim()).filter(Boolean)
              : DEFAULT_MGUIRC.inputs,
          viewports:
            typeof viewportsFlag === "string"
              ? viewportsFlag.split(",").map((s) => s.trim()).filter(Boolean)
              : DEFAULT_MGUIRC.viewports,
          a11yBaseline:
            typeof a11yFlag === "string" ? a11yFlag : DEFAULT_MGUIRC.a11yBaseline,
        });

        const written = saveMguiRc(candidate, cwd);
        out(`Wrote ${written}\n${JSON.stringify(candidate, null, 2)}\n`);
        return 0;
      }

      case "install": {
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const targetFlag =
          typeof flags.get("target") === "string"
            ? (flags.get("target") as string)
            : "agents";
        const projectMode = flags.get("project") === true;
        const customDir =
          typeof flags.get("dir") === "string" ? (flags.get("dir") as string) : undefined;
        const dryRun = flags.get("dry-run") === true;

        const dests = resolveInstallDestinations(
          targetFlag,
          projectMode,
          customDir,
          cwd,
          home
        );
        for (const dest of dests) {
          if (!dryRun) {
            mkdirSync(dirname(dest), { recursive: true });
            cpSync(skillsDir, dest, { recursive: true, force: true });
          }
          out(`${dryRun ? "[dry-run] Would install" : "Installed"} -> ${dest}\n`);
        }
        return 0;
      }

      case "uninstall": {
        const targetFlag =
          typeof flags.get("target") === "string"
            ? (flags.get("target") as string)
            : "agents";
        const projectMode = flags.get("project") === true;
        const customDir =
          typeof flags.get("dir") === "string" ? (flags.get("dir") as string) : undefined;
        const dryRun = flags.get("dry-run") === true;

        const dests = resolveInstallDestinations(
          targetFlag,
          projectMode,
          customDir,
          cwd,
          home
        );
        for (const dest of dests) {
          if (existsSync(dest)) {
            if (!dryRun) {
              rmSync(dest, { recursive: true, force: true });
            }
            out(`${dryRun ? "[dry-run] Would remove" : "Removed"} ${dest}\n`);
          } else {
            out(`Not installed at ${dest}\n`);
          }
        }
        return 0;
      }

      case "update": {
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const targetFlag =
          typeof flags.get("target") === "string"
            ? (flags.get("target") as string)
            : "all";
        const projectMode = flags.get("project") === true;
        const customDir =
          typeof flags.get("dir") === "string" ? (flags.get("dir") as string) : undefined;
        const dryRun = flags.get("dry-run") === true;

        const dests = resolveInstallDestinations(
          targetFlag,
          projectMode,
          customDir,
          cwd,
          home
        );
        let updated = 0;
        for (const dest of dests) {
          if (existsSync(dest) || customDir) {
            if (!dryRun) {
              mkdirSync(dirname(dest), { recursive: true });
              cpSync(skillsDir, dest, { recursive: true, force: true });
            }
            out(`${dryRun ? "[dry-run] Would update" : "Updated"} ${dest} (v${CLI_VERSION})\n`);
            updated += 1;
          }
        }
        if (updated === 0) {
          out("No existing skill installations found. Run `modern-game-ui-guidance install` first.\n");
        }
        return 0;
      }

      default:
        errOut(`Unknown command "${cmd}". Run --help for usage.\n`);
        return 1;
    }
  } catch (err) {
    errOut(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}
