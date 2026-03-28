#!/usr/bin/env node

import { execSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import {
  parseDiff,
  analyze,
  renderTerminal,
  renderMarkdown,
  countDiffLines,
} from "@logicdiff/core";
import type { LogicDiff } from "@logicdiff/core";

const USAGE = `
logicdiff — See what agents meant, not just what changed

Usage:
  logicdiff analyze [options]        Analyze current branch diff
  logicdiff show <file>              Render a saved .logicdiff.json
  logicdiff --help                   Show this help

Options:
  --base <ref>        Base ref to diff against (default: main)
  --head <ref>        Head ref (default: HEAD)
  --format <fmt>      Output format: terminal (default), markdown, json
  --model <model>     Claude model to use (default: claude-sonnet-4-20250514)
  --output <file>     Write JSON output to file
  --max-lines <n>     Max diff lines to send to LLM (default: 2000)
  --stdin             Read diff from stdin instead of git
`;

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }

  const command = args[0];

  if (command === "analyze") {
    await runAnalyze(args.slice(1));
  } else if (command === "show") {
    runShow(args.slice(1));
  } else {
    console.error(`Unknown command: ${command}`);
    console.log(USAGE);
    process.exit(1);
  }
}

async function runAnalyze(args: string[]) {
  const base = getArg(args, "--base") ?? "main";
  const head = getArg(args, "--head") ?? "HEAD";
  const format = getArg(args, "--format") ?? "terminal";
  const model = getArg(args, "--model");
  const output = getArg(args, "--output");
  const maxLines = parseInt(getArg(args, "--max-lines") ?? "2000", 10);
  const useStdin = args.includes("--stdin");

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("Error: ANTHROPIC_API_KEY environment variable is required");
    process.exit(1);
  }

  // Get diff
  let rawDiff: string;
  if (useStdin) {
    rawDiff = readFileSync("/dev/stdin", "utf-8");
  } else {
    try {
      rawDiff = execSync(`git diff ${base}...${head}`, {
        encoding: "utf-8",
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch {
      // Fallback to two-dot diff if three-dot fails
      rawDiff = execSync(`git diff ${base} ${head}`, {
        encoding: "utf-8",
        maxBuffer: 10 * 1024 * 1024,
      });
    }
  }

  if (!rawDiff.trim()) {
    console.log("No diff found.");
    process.exit(0);
  }

  const diff = parseDiff(rawDiff);
  const lineCount = countDiffLines(diff);

  console.error(
    `Analyzing ${diff.files.length} files, ${lineCount} diff lines...`
  );

  // Get commit messages for context
  let commitMessages: string[] = [];
  if (!useStdin) {
    try {
      const log = execSync(`git log --oneline ${base}...${head}`, {
        encoding: "utf-8",
      });
      commitMessages = log.trim().split("\n").filter(Boolean);
    } catch {
      // Non-critical, continue without commit messages
    }
  }

  // Get SHAs
  let baseSha = base;
  let headSha = head;
  try {
    baseSha = execSync(`git rev-parse ${base}`, { encoding: "utf-8" }).trim();
    headSha = execSync(`git rev-parse ${head}`, { encoding: "utf-8" }).trim();
  } catch {
    // Use the ref strings as-is
  }

  const result = await analyze(diff, baseSha, headSha, {
    apiKey,
    model: model ?? undefined,
    maxDiffLines: maxLines,
    commitMessages,
  });

  // Output
  if (output) {
    writeFileSync(output, JSON.stringify(result, null, 2));
    console.error(`JSON written to ${output}`);
  }

  switch (format) {
    case "json":
      console.log(JSON.stringify(result, null, 2));
      break;
    case "markdown":
      console.log(renderMarkdown(result));
      break;
    case "terminal":
    default:
      console.log(renderTerminal(result));
      break;
  }
}

function runShow(args: string[]) {
  const file = args[0];
  if (!file) {
    console.error("Usage: logicdiff show <file.logicdiff.json>");
    process.exit(1);
  }

  if (!existsSync(file)) {
    console.error(`File not found: ${file}`);
    process.exit(1);
  }

  const raw = readFileSync(file, "utf-8");
  const ld: LogicDiff = JSON.parse(raw);

  const format = getArg(args, "--format") ?? "terminal";
  switch (format) {
    case "json":
      console.log(JSON.stringify(ld, null, 2));
      break;
    case "markdown":
      console.log(renderMarkdown(ld));
      break;
    default:
      console.log(renderTerminal(ld));
      break;
  }
}

function getArg(args: string[], flag: string): string | null {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return null;
  return args[idx + 1];
}

main().catch((err) => {
  console.error("Fatal error:", err.message ?? err);
  process.exit(1);
});
