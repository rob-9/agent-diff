import * as core from "@actions/core";
import * as github from "@actions/github";
import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import {
  parseDiff,
  analyze,
  renderMarkdown,
  renderAnnotations,
} from "@logicdiff/core";
import type { LogicDiff } from "@logicdiff/core";

async function run() {
  try {
    const anthropicKey = core.getInput("anthropic-api-key", { required: true });
    const githubToken = core.getInput("github-token", { required: true });
    const model = core.getInput("model") || "claude-sonnet-4-20250514";
    const maxLines = parseInt(core.getInput("max-diff-lines") || "2000", 10);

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
    const baseSha = pr.base.sha as string;
    const headSha = pr.head.sha as string;

    core.info(`Analyzing PR #${prNumber}: ${baseSha.slice(0, 7)}..${headSha.slice(0, 7)}`);

    // Check for pre-computed .logicdiff.json
    let result: LogicDiff | null = null;
    const precomputed = ".logicdiff.json";
    if (existsSync(precomputed)) {
      core.info("Found .logicdiff.json — using pre-computed analysis");
      result = JSON.parse(readFileSync(precomputed, "utf-8"));
    }

    if (!result) {
      // Fetch diff via GitHub API
      const { data: diffText } = await octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: prNumber,
        mediaType: { format: "diff" },
      });

      const diff = parseDiff(diffText as unknown as string);

      // Get commit messages
      const { data: commits } = await octokit.rest.pulls.listCommits({
        owner,
        repo,
        pull_number: prNumber,
      });
      const commitMessages = commits.map(
        (c) => `${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0]}`
      );

      core.info(
        `Analyzing ${diff.files.length} files with ${commitMessages.length} commits...`
      );

      result = await analyze(diff, baseSha, headSha, {
        apiKey: anthropicKey,
        model,
        maxDiffLines: maxLines,
        commitMessages,
      });

      result.pr = { owner, repo, number: prNumber };
    }

    // Post PR comment
    const markdown = renderMarkdown(result);

    // Check for existing comment to update
    const { data: comments } = await octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: prNumber,
    });
    const existing = comments.find(
      (c) => c.body?.startsWith("## Logic Diff") && c.performed_via_github_app?.id !== undefined
    );

    if (existing) {
      await octokit.rest.issues.updateComment({
        owner,
        repo,
        comment_id: existing.id,
        body: markdown,
      });
      core.info(`Updated existing Logic Diff comment #${existing.id}`);
    } else {
      await octokit.rest.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body: markdown,
      });
      core.info("Posted Logic Diff comment on PR");
    }

    // Create Check Run with annotations
    const annotations = renderAnnotations(result);
    if (annotations.length > 0) {
      await octokit.rest.checks.create({
        owner,
        repo,
        name: "Logic Diff",
        head_sha: headSha,
        status: "completed",
        conclusion: "neutral",
        output: {
          title: `Logic Diff: ${result.operations.length} operations`,
          summary: result.summary.intent,
          annotations,
        },
      });
      core.info(`Created Check Run with ${annotations.length} annotations`);
    }

    // Set outputs
    core.setOutput("operations-count", result.operations.length);
    core.setOutput("summary", result.summary.intent);
    core.setOutput("json", JSON.stringify(result));
  } catch (error) {
    if (error instanceof Error) {
      core.setFailed(error.message);
    } else {
      core.setFailed("An unexpected error occurred");
    }
  }
}

run();
