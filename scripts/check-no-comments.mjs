#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const STAGED = process.argv.includes("--staged");

const CODE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts"]);
const JSX_EXTENSIONS = new Set([".jsx", ".tsx"]);
const YAML_EXTENSIONS = new Set([".yaml", ".yml"]);
const SHELL_EXTENSIONS = new Set([".sh", ".bash"]);
const SHELL_DIRS = new Set([".githooks"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".pack"]);

const YAML_SCHEMA_DIRECTIVE = /^\s*#\s*yaml-language-server:\s*\$schema=/;

function trackFiles() {
  if (STAGED) {
    const out = execFileSync(
      "git",
      ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
      { cwd: ROOT, encoding: "utf8" },
    );
    return out.split("\0").filter(Boolean);
  }
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  return out
    .split("\0")
    .filter(Boolean)
    .filter((f) => {
      const parts = f.split("/");
      return !parts.some((p) => SKIP_DIRS.has(p));
    });
}

function readSource(file) {
  if (STAGED) {
    return execFileSync("git", ["show", `:${file}`], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    });
  }
  return readFileSync(ROOT + file, "utf8");
}

function isShellFile(file) {
  const ext = extname(file);
  if (SHELL_EXTENSIONS.has(ext)) return true;
  const parts = file.split("/");
  return parts.some((p) => SHELL_DIRS.has(p));
}

function findCodeComments(source, file) {
  const ext = extname(file);
  const plugins = ["typescript"];
  if (JSX_EXTENSIONS.has(ext)) {
    plugins.push("jsx");
  }
  const ast = parse(source, {
    sourceType: "module",
    plugins,
    allowImportExportEverywhere: true,
  });
  const issues = [];
  for (const comment of ast.comments ?? []) {
    issues.push({
      line: comment.loc.start.line,
      text: comment.value.trim(),
    });
  }
  return issues;
}

function findHashComments(source, options) {
  const { shebang = false, directive = null } = options;
  const issues = [];
  const lines = source.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let inSingle = false;
    let inDouble = false;
    let commentStart = -1;

    for (let j = 0; j < line.length; j++) {
      const ch = line[j];

      if (inSingle) {
        if (ch === "'") {
          if (j + 1 < line.length && line[j + 1] === "'") {
            j++;
          } else {
            inSingle = false;
          }
        }
        continue;
      }

      if (inDouble) {
        if (ch === "\\") {
          j++;
          continue;
        }
        if (ch === '"') {
          inDouble = false;
        }
        continue;
      }

      if (ch === "'") {
        inSingle = true;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        continue;
      }
      if (ch === "#" && (j === 0 || line[j - 1] === " " || line[j - 1] === "\t")) {
        commentStart = j;
        break;
      }
    }

    if (commentStart < 0) continue;

    const raw = line.substring(commentStart);
    if (shebang && i === 0 && raw.startsWith("#!")) continue;

    const text = raw.substring(1).trim();
    if (!text) continue;
    if (directive?.test(raw)) continue;

    issues.push({ line: i + 1, text });
  }

  return issues;
}

function main() {
  const files = trackFiles();
  let failed = false;

  for (const file of files) {
    const ext = extname(file);
    const isCode = CODE_EXTENSIONS.has(ext);
    const isYaml = YAML_EXTENSIONS.has(ext);
    const isShell = isShellFile(file);
    const isJson = ext === ".json";
    if (!isCode && !isYaml && !isShell && !isJson) continue;

    let source;
    try {
      source = readSource(file);
    } catch (err) {
      console.error(`${file}: read error: ${err.message}`);
      failed = true;
      continue;
    }

    let issues = [];
    if (isCode) {
      try {
        issues = findCodeComments(source, file);
      } catch (err) {
        console.error(`${file}: parse error: ${err.message}`);
        failed = true;
        continue;
      }
    } else if (isYaml) {
      issues = findHashComments(source, { directive: YAML_SCHEMA_DIRECTIVE });
    } else if (isShell) {
      issues = findHashComments(source, { shebang: true });
    } else if (isJson) {
      try {
        JSON.parse(source);
      } catch (err) {
        console.error(`${file}: invalid JSON: ${err.message}`);
        failed = true;
        continue;
      }
    }

    for (const issue of issues) {
      console.error(`${file}:${issue.line}: code comment not allowed: ${issue.text}`);
      failed = true;
    }
  }

  if (failed) {
    console.error("\nCode comments are not allowed in this repository. Remove them and re-run.");
    process.exit(1);
  }

  console.log("No code comments found.");
}

main();
