import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EVALS_DIR = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(EVALS_DIR, "..");
const DASHBOARD_DIR = resolve(REPO_ROOT, "dashboard");
const PORT = Number(process.env.PORT ?? 4321);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
  let targetFile: string;
  if (urlPath === "/" || urlPath === "/index.html") {
    targetFile = resolve(DASHBOARD_DIR, "index.html");
  } else if (urlPath === "/evals/results.json") {
    targetFile = resolve(EVALS_DIR, "results.json");
  } else if (urlPath.startsWith("/evals/")) {
    targetFile = resolve(REPO_ROOT, urlPath.slice(1));
  } else {
    targetFile = resolve(DASHBOARD_DIR, urlPath.slice(1));
  }

  if (
    (!targetFile.startsWith(DASHBOARD_DIR) && !targetFile.startsWith(EVALS_DIR)) ||
    !existsSync(targetFile) ||
    !statSync(targetFile).isFile()
  ) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = extname(targetFile).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
  createReadStream(targetFile).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Modern Game UI Evaluation Dashboard running at http://127.0.0.1:${PORT}/`);
});
