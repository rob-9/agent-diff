#!/usr/bin/env npx tsx
/**
 * Logic Diff — Proof of Concept
 *
 * Quick single-file script to validate the concept.
 * Usage:
 *   git diff HEAD~3..HEAD | ANTHROPIC_API_KEY=sk-... npx tsx poc.ts
 *   # or
 *   ANTHROPIC_API_KEY=sk-... npx tsx poc.ts --base HEAD~5 --head HEAD
 */

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseDiff, analyze, renderTerminal, countDiffLines } from "./packages/core/dist/index.js";

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("Set ANTHROPIC_API_KEY to run the PoC");
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const baseIdx = args.indexOf("--base");
  const headIdx = args.indexOf("--head");
  const base = baseIdx !== -1 ? args[baseIdx + 1] : null;
  const head = headIdx !== -1 ? args[headIdx + 1] : null;

  let rawDiff: string;
  if (base && head) {
    rawDiff = execSync(`git diff ${base}...${head}`, {
      encoding: "utf-8",
      maxBuffer: 10 * 1024 * 1024,
    });
  } else if (!process.stdin.isTTY) {
    rawDiff = readFileSync("/dev/stdin", "utf-8");
  } else {
    console.error("Usage: git diff ... | npx tsx poc.ts");
    console.error("   or: npx tsx poc.ts --base <ref> --head <ref>");
    process.exit(1);
  }

  if (!rawDiff.trim()) {
    console.log("Empty diff — nothing to analyze.");
    process.exit(0);
  }

  const diff = parseDiff(rawDiff);
  console.error(
    `Parsed ${diff.files.length} files, ${countDiffLines(diff)} diff lines`
  );

  let baseSha = base ?? "unknown";
  let headSha = head ?? "unknown";
  try {
    if (base) baseSha = execSync(`git rev-parse ${base}`, { encoding: "utf-8" }).trim();
    if (head) headSha = execSync(`git rev-parse ${head}`, { encoding: "utf-8" }).trim();
  } catch { /* use refs as-is */ }

  let commitMessages: string[] = [];
  if (base && head) {
    try {
      const log = execSync(`git log --oneline ${base}...${head}`, { encoding: "utf-8" });
      commitMessages = log.trim().split("\n").filter(Boolean);
    } catch { /* non-critical */ }
  }

  console.error("Sending to Claude for analysis...");

  const result = await analyze(diff, baseSha, headSha, {
    apiKey,
    commitMessages,
  });

  console.log(renderTerminal(result));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
