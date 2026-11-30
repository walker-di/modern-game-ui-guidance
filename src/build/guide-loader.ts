import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import matter from "@11ty/gray-matter";
import {
  GUIDE_CATEGORIES,
  GUIDE_TARGETS,
  type GuideCategory,
  type GuideChunk,
  type GuideFrontmatter,
  type GuideRecord,
  type GuideTarget,
} from "../core/types.ts";
import { tokenize } from "../rag/tokenizer.ts";

export interface LoadedGuideSource {
  record: GuideRecord;
  frontmatter: GuideFrontmatter;
  body: string;
  rawContent: string;
  demoContent?: string;
}

function assertString(val: unknown, field: string, file: string): string {
  if (typeof val !== "string" || val.trim().length === 0) {
    throw new Error(`${file}: frontmatter "${field}" must be a non-empty string`);
  }
  return val.trim();
}

function assertStringArray(
  val: unknown,
  field: string,
  file: string,
  allowEmpty = false
): string[] {
  if (!Array.isArray(val)) {
    throw new Error(`${file}: frontmatter "${field}" must be an array`);
  }
  const items = val.map((item) => {
    if (typeof item !== "string" || item.trim().length === 0) {
      throw new Error(
        `${file}: frontmatter "${field}" entries must be non-empty strings`
      );
    }
    return item.trim();
  });
  if (!allowEmpty && items.length === 0) {
    throw new Error(`${file}: frontmatter "${field}" must not be empty`);
  }
  return items;
}

export function validateFrontmatter(
  data: Record<string, unknown>,
  expectedCategory: string,
  expectedId: string,
  filePath: string
): GuideFrontmatter {
  const id = assertString(data.id, "id", filePath);
  if (id !== expectedId) {
    throw new Error(
      `${filePath}: frontmatter "id" (${id}) must match directory name (${expectedId})`
    );
  }

  const category = assertString(data.category, "category", filePath);
  if (!GUIDE_CATEGORIES.includes(category as GuideCategory)) {
    throw new Error(
      `${filePath}: invalid category "${category}" (expected one of ${GUIDE_CATEGORIES.join(", ")})`
    );
  }
  if (category !== expectedCategory) {
    throw new Error(
      `${filePath}: frontmatter "category" (${category}) must match parent folder (${expectedCategory})`
    );
  }

  const title = assertString(data.title, "title", filePath);
  const description = assertString(data.description, "description", filePath);

  const rawTargets = assertStringArray(data.targets, "targets", filePath, false);
  for (const target of rawTargets) {
    if (!GUIDE_TARGETS.includes(target as GuideTarget)) {
      throw new Error(
        `${filePath}: invalid target "${target}" (expected one of ${GUIDE_TARGETS.join(", ")})`
      );
    }
  }

  const tags = assertStringArray(data.tags, "tags", filePath, false);
  const xagRefs = assertStringArray(data.xagRefs, "xagRefs", filePath, true);

  return {
    id,
    title,
    category: category as GuideCategory,
    description,
    targets: rawTargets as GuideTarget[],
    tags,
    xagRefs,
  };
}

export function loadAllGuides(guidesRoot: string): LoadedGuideSource[] {
  const root = resolve(guidesRoot);
  if (!existsSync(root)) {
    return [];
  }

  const categoryDirs = readdirSync(root)
    .filter((entry) => statSync(join(root, entry)).isDirectory())
    .sort();

  const guides: LoadedGuideSource[] = [];
  const seenIds = new Set<string>();

  for (const catDir of categoryDirs) {
    const catPath = join(root, catDir);
    const guideDirs = readdirSync(catPath)
      .filter((entry) => statSync(join(catPath, entry)).isDirectory())
      .sort();

    for (const idDir of guideDirs) {
      const guideDir = join(catPath, idDir);
      const guideFile = join(guideDir, "guide.md");
      if (!existsSync(guideFile)) {
        throw new Error(`Missing guide.md inside ${guideDir}`);
      }

      const rawContent = readFileSync(guideFile, "utf8");
      const parsed = matter(rawContent);
      const fm = validateFrontmatter(
        (parsed.data ?? {}) as Record<string, unknown>,
        catDir,
        idDir,
        relative(root, guideFile)
      );

      if (seenIds.has(fm.id)) {
        throw new Error(`Duplicate guide id "${fm.id}" at ${guideFile}`);
      }
      seenIds.add(fm.id);

      const demoFile = join(guideDir, "demo.html");
      const hasDemo = existsSync(demoFile);
      const demoContent = hasDemo ? readFileSync(demoFile, "utf8") : undefined;

      const record: GuideRecord = {
        ...fm,
        kind: fm.id === fm.category ? "discipline" : "use-case",
        path: `guides/${fm.category}/${fm.id}/guide.md`,
        hasDemo,
        demoPath: hasDemo ? `guides/${fm.category}/${fm.id}/demo.html` : undefined,
      };

      guides.push({
        record,
        frontmatter: fm,
        body: parsed.content.trim(),
        rawContent,
        demoContent,
      });
    }
  }

  return guides;
}

export function chunkGuide(guide: LoadedGuideSource): GuideChunk[] {
  const lines = guide.body.split(/\r?\n/);
  const sections: Array<{ heading: string; lines: string[] }> = [];
  let currentHeading = guide.frontmatter.title;
  let currentLines: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence) {
      const headingMatch = line.match(/^(#{2,3})\s+(.+?)\s*$/);
      if (headingMatch) {
        if (currentLines.join("\n").trim().length > 0) {
          sections.push({ heading: currentHeading, lines: currentLines });
        }
        currentHeading = headingMatch[2]!.trim();
        currentLines = [];
        continue;
      }
    }
    currentLines.push(line);
  }
  if (currentLines.join("\n").trim().length > 0) {
    sections.push({ heading: currentHeading, lines: currentLines });
  }

  if (sections.length === 0) {
    sections.push({
      heading: guide.frontmatter.title,
      lines: [guide.frontmatter.description],
    });
  }

  return sections.map((sec, idx) => {
    const text = sec.lines.join("\n").trim();
    const combinedForCount = [
      guide.frontmatter.title,
      sec.heading,
      guide.frontmatter.description,
      guide.frontmatter.tags.join(" "),
      text,
    ].join("\n");
    const tokens = tokenize(combinedForCount);
    return {
      chunkId: `${guide.frontmatter.id}#${idx}`,
      guideId: guide.frontmatter.id,
      category: guide.frontmatter.category,
      title: guide.frontmatter.title,
      heading: sec.heading,
      description: guide.frontmatter.description,
      targets: guide.frontmatter.targets,
      tags: guide.frontmatter.tags,
      xagRefs: guide.frontmatter.xagRefs,
      text,
      tokenCount: tokens.length,
    };
  });
}

export function getPackageRoot(fromUrl: string): string {
  let current = dirname(fileURLToPath(fromUrl));
  while (true) {
    if (existsSync(join(current, "package.json"))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error("Could not locate repository root (package.json)");
    }
    current = parent;
  }
}

export function getGuideSlugFromPath(guideFilePath: string): string {
  return basename(dirname(guideFilePath));
}
