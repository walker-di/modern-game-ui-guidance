import type { LegacyFinding } from "../core/types.ts";
import type { LegacyRule, ScanFile } from "./types.ts";

export interface TextSpan {
  content: string;
  baseOffset: number;
}

export interface CssBlock {
  selector: string;
  body: string;
  startOffset: number;
  endOffset: number;
  enclosingAtRules?: string[];
}

/**
 * Replaces JS/CSS comments with spaces of identical length so character
 * offsets remain 1:1 with the original file content.
 */
export function maskComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, prefix: string) => {
      return prefix + " ".repeat(m.length - prefix.length);
    });
}

/**
 * Replaces HTML comments with spaces of identical length.
 */
export function maskHtmlComments(source: string): string {
  return source.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
}

/**
 * Converts a 0-based character offset in `content` into 1-based line & column.
 */
export function offsetToLineCol(
  content: string,
  offset: number
): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, content.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return {
    line,
    column: clamped - lastNewline,
  };
}

/**
 * Builds a LegacyFinding at a character offset in `file.content`.
 */
export function makeFinding(
  rule: LegacyRule,
  file: ScanFile,
  offset: number,
  message: string,
  evidenceOverride?: string
): LegacyFinding {
  const { line, column } = offsetToLineCol(file.content, offset);
  const rawLine = file.lines[line - 1] ?? "";
  const evidence = (evidenceOverride ?? rawLine).trim().slice(0, 180);
  return {
    ruleId: rule.id,
    severity: rule.severity,
    guideId: rule.guideId,
    file: file.relPath,
    line,
    column,
    message,
    evidence,
    keepWhen: rule.keepWhen,
    dropWhen: rule.dropWhen,
  };
}

/**
 * Extracts `<style>` blocks from HTML/Svelte/Vue, or returns the full file
 * for `.css` / `.scss`.
 */
export function extractStyleSpans(file: ScanFile): TextSpan[] {
  if (file.ext === ".css" || file.ext === ".scss") {
    return [{ content: file.content, baseOffset: 0 }];
  }
  if (file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue") {
    const spans: TextSpan[] = [];
    const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(file.content)) !== null) {
      const inner = m[1] ?? "";
      const tagEnd = m[0].indexOf(">") + 1;
      spans.push({
        content: inner,
        baseOffset: m.index + tagEnd,
      });
    }
    return spans;
  }
  return [];
}

/**
 * Extracts `<script>` blocks from HTML/Svelte/Vue, or returns the full file
 * for JS/TS modules.
 */
export function extractScriptSpans(file: ScanFile): TextSpan[] {
  if (
    file.ext === ".ts" ||
    file.ext === ".js" ||
    file.ext === ".tsx" ||
    file.ext === ".jsx" ||
    file.ext === ".mjs"
  ) {
    return [{ content: file.content, baseOffset: 0 }];
  }
  if (file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue") {
    const spans: TextSpan[] = [];
    const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(file.content)) !== null) {
      const inner = m[1] ?? "";
      const tagEnd = m[0].indexOf(">") + 1;
      spans.push({
        content: inner,
        baseOffset: m.index + tagEnd,
      });
    }
    return spans;
  }
  return [];
}

/**
 * Parses top-level and nested CSS blocks `{ ... }` with exact offsets relative
 * to `span.baseOffset`. Handles `@media` / `@keyframes` cleanly by also yielding
 * inner rule blocks.
 */
export function parseCssBlocks(span: TextSpan): CssBlock[] {
  const masked = maskComments(span.content);
  const blocks: CssBlock[] = [];
  const stack: Array<{ headerStart: number; braceOpen: number; selector: string }> =
    [];

  let headerStart = 0;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === "{") {
      const rawSel = masked.slice(headerStart, i).trim();
      stack.push({ headerStart, braceOpen: i, selector: rawSel });
      headerStart = i + 1;
    } else if (ch === "}") {
      const top = stack.pop();
      if (top) {
        const rawHeader = masked.slice(top.headerStart, top.braceOpen);
        const leadingWs = rawHeader.length - rawHeader.trimStart().length;
        const enclosingAtRules = stack
          .map((entry) => entry.selector)
          .filter((sel) => sel.startsWith("@"));
        blocks.push({
          selector: top.selector,
          body: masked.slice(top.braceOpen + 1, i),
          startOffset: span.baseOffset + top.headerStart + leadingWs,
          endOffset: span.baseOffset + i + 1,
          enclosingAtRules,
        });
      }
      headerStart = i + 1;
    } else if (ch === ";") {
      if (stack.length === 0 || !masked.slice(headerStart, i).includes("{")) {
        headerStart = i + 1;
      }
    }
  }
  return blocks;
}

/**
 * Extracts balanced brace blocks starting at the opening `{` index.
 */
export function extractBraceBlock(source: string, openBraceIndex: number): string {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i];
    const prev = i > 0 ? source[i - 1] : "";
    if (prev === "\\") continue;
    if (!inDouble && !inBacktick && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && !inBacktick && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === "`") {
      inBacktick = !inBacktick;
      continue;
    }
    if (inSingle || inDouble || inBacktick) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(openBraceIndex, i + 1);
      }
    }
  }
  return source.slice(openBraceIndex);
}
