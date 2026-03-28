import * as core from "@actions/core";
import * as github from "@actions/github";
import { readFileSync, existsSync } from "node:fs";
import {
  parseSession,
  analyzeTrace,
  renderTraceMarkdown,
} from "@logicdiff/core";
import type { TraceAnalysis } from "@logicdiff/core";

async function run() {
  try {
    const githubToken = core.getInput("github-token", { required: true });
    const tracePath = core.getInput("trace-file");

    const octokit = github.getOctokit(githubToken);
    const { context } = github;

    if (!context.payload.pull_request) {
      core.info("Not a pull request event — skipping.");
      return;
    }

    const pr = context.payload.pull_request;
    const owner = context.repo.owner;
    const repo = context.repo.repo;
    const prNumber = pr.number;

    let trace: TraceAnalysis;

    if (tracePath && existsSync(tracePath)) {
      // Pre-computed trace JSON
      trace = JSON.parse(readFileSync(tracePath, "utf-8"));
    } else {
      // Look for .agentrace.jsonl (Claude Code session exported alongside the PR)
      const sessionPath = ".agentrace.jsonl";
      if (!existsSync(sessionPath)) {
        core.info("No agent trace found (.agentrace.jsonl or --trace-file). Skipping.");
        return;
      }
      const session = parseSession(sessionPath);
      trace = analyzeTrace(session);
    }

    core.info(`Trace: ${trace.steps.length} steps, ${trace.warnings.length} warnings`);

    const markdown = renderTraceMarkdown(trace);

    // Upsert PR comment
    const { data: comments } = await octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: prNumber,
    });
    const existing = comments.find((c) => c.body?.startsWith("## Agent Trace"));

    if (existing) {
      await octokit.rest.issues.updateComment({
        owner,
        repo,
        comment_id: existing.id,
        body: markdown,
      });
      core.info(`Updated Agent Trace comment #${existing.id}`);
    } else {
      await octokit.rest.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body: markdown,
      });
      core.info("Posted Agent Trace comment on PR");
    }

    // Set outputs
    core.setOutput("steps", trace.steps.length);
    core.setOutput("warnings", trace.warnings.length);
    core.setOutput("json", JSON.stringify(trace));
  } catch (error) {
    if (error instanceof Error) {
      core.setFailed(error.message);
    } else {
      core.setFailed("An unexpected error occurred");
    }
  }
}

run();
