#!/usr/bin/env node

import { execSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import {
  parseSession,
  listSessions,
  resolveProjectDir,
  analyzeTrace,
  renderTraceTerminal,
  renderTraceMarkdown,
  renderSessionListTerminal,
} from "@logicdiff/core";

const USAGE = `
agentrace — See what agents meant, not just what changed

Usage:
  agentrace list [options]            List recent agent sessions
  agentrace show <session-id>         Show execution trace for a session
  agentrace show --latest             Show trace for the most recent session
  agentrace show --branch <branch>    Show trace for a branch
  agentrace --help                    Show this help

Options:
  --cwd <dir>         Working directory (default: current directory)
  --format <fmt>      Output format: terminal (default), markdown, json
  --limit <n>         Max sessions to list (default: 10)
`;

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }

  const command = args[0];

  if (command === "list") {
    runList(args.slice(1));
  } else if (command === "show") {
    runShow(args.slice(1));
  } else {
    console.error(`Unknown command: ${command}`);
    console.log(USAGE);
    process.exit(1);
  }
}

function runList(args: string[]) {
  const cwd = getArg(args, "--cwd") ?? process.cwd();
  const limit = parseInt(getArg(args, "--limit") ?? "10", 10);
  const format = getArg(args, "--format") ?? "terminal";

  const projectDir = resolveProjectDir(cwd);
  if (!existsSync(projectDir)) {
    console.error(`No Claude Code sessions found for ${cwd}`);
    console.error(`Expected directory: ${projectDir}`);
    process.exit(1);
  }

  const sessions = listSessions(projectDir).slice(0, limit);

  if (sessions.length === 0) {
    console.log("No sessions found.");
    process.exit(0);
  }

  switch (format) {
    case "json":
      console.log(JSON.stringify(sessions, null, 2));
      break;
    case "markdown":
    case "terminal":
    default:
      console.log(renderSessionListTerminal(sessions));
      break;
  }
}

function runShow(args: string[]) {
  const cwd = getArg(args, "--cwd") ?? process.cwd();
  const format = getArg(args, "--format") ?? "terminal";
  const branch = getArg(args, "--branch");
  const latest = args.includes("--latest");

  const projectDir = resolveProjectDir(cwd);
  if (!existsSync(projectDir)) {
    console.error(`No Claude Code sessions found for ${cwd}`);
    process.exit(1);
  }

  let sessionPath: string;

  if (latest || branch) {
    const sessions = listSessions(projectDir);
    let target = sessions[0];

    if (branch) {
      const match = sessions.find((s) => s.branch === branch);
      if (!match) {
        console.error(`No session found for branch: ${branch}`);
        console.error(`Available branches: ${[...new Set(sessions.map((s) => s.branch))].join(", ")}`);
        process.exit(1);
      }
      target = match;
    }

    if (!target) {
      console.error("No sessions found.");
      process.exit(1);
    }

    sessionPath = target.filePath;
  } else {
    const sessionId = args.find((a) => !a.startsWith("--"));
    if (!sessionId) {
      console.error("Usage: agentrace show <session-id> | --latest | --branch <branch>");
      process.exit(1);
    }

    // Find session file by prefix match
    const sessions = listSessions(projectDir);
    const match = sessions.find((s) => s.id.startsWith(sessionId));
    if (!match) {
      console.error(`No session found matching: ${sessionId}`);
      process.exit(1);
    }
    sessionPath = match.filePath;
  }

  const session = parseSession(sessionPath);
  const trace = analyzeTrace(session);

  switch (format) {
    case "json":
      console.log(JSON.stringify(trace, null, 2));
      break;
    case "markdown":
      console.log(renderTraceMarkdown(trace));
      break;
    case "terminal":
    default:
      console.log(renderTraceTerminal(trace));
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
