import Anthropic from "@anthropic-ai/sdk";
import { LogicDiff, LogicOperation, ParsedDiff, AnalyzerOptions } from "./types.js";
import { summarizeDiff, countDiffLines } from "./parser.js";

const SYSTEM_PROMPT = `You are a code review assistant that decomposes pull request diffs into semantic "logic operations" — the conceptual things the author did, not just what lines changed.

Your job: given a unified diff, identify 2-8 distinct operations the author performed, and map each to the specific file/line ranges it affects.

Rules:
1. Each operation should represent a single conceptual change (e.g., "Add JWT auth middleware", "Update API client for new tokens")
2. Every changed line should belong to exactly one operation — no orphaned hunks
3. Operations should be ordered by reading dependency (foundational changes first)
4. Categorize each operation: structural (reorganize/rename), behavioral (logic change), configuration (deps/config), cosmetic (formatting/comments), test
5. Assign a confidence score (0-1) reflecting how certain you are about the grouping
6. For spans, use the NEW file line numbers for added/modified lines and OLD file line numbers for removed lines

Respond with ONLY valid JSON matching this schema (no markdown, no explanation):
{
  "operations": [
    {
      "id": "op1",
      "label": "Short label (5-10 words)",
      "description": "1-3 sentences: what changed and why",
      "category": "structural|behavioral|configuration|cosmetic|test",
      "spans": [
        {
          "file": "path/to/file.ts",
          "startLine": 10,
          "endLine": 25,
          "side": "added|removed|modified",
          "role": "definition|callsite|import|config|test"
        }
      ],
      "dependsOn": [],
      "confidence": 0.9
    }
  ],
  "summary": {
    "intent": "One sentence: what this PR accomplishes overall",
    "category": "feature|bugfix|refactor|perf|infra|test",
    "riskAreas": ["area1", "area2"],
    "tradeoffs": ["tradeoff1"]
  }
}`;

export async function analyze(
  diff: ParsedDiff,
  baseSha: string,
  headSha: string,
  options: AnalyzerOptions
): Promise<LogicDiff> {
  const totalLines = countDiffLines(diff);
  const maxLines = options.maxDiffLines ?? 2000;
  const diffText = summarizeDiff(diff, maxLines);
  const model = options.model ?? "claude-sonnet-4-20250514";

  let userPrompt = `Analyze this diff and decompose it into semantic logic operations.\n\n`;
  if (options.commitMessages?.length) {
    userPrompt += `Commit messages:\n${options.commitMessages.map((m) => `- ${m}`).join("\n")}\n\n`;
  }
  userPrompt += `Files changed: ${diff.files.map((f) => `${f.path} (${f.status})`).join(", ")}\n`;
  userPrompt += `Total diff lines: ${totalLines}${totalLines > maxLines ? ` (truncated to ${maxLines})` : ""}\n\n`;
  userPrompt += `Diff:\n\`\`\`\n${diffText}\n\`\`\``;

  const client = new Anthropic({ apiKey: options.apiKey });

  const response = await client.messages.create({
    model,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userPrompt }],
  });

  const text = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");

  const parsed = JSON.parse(text) as {
    operations: LogicOperation[];
    summary: LogicDiff["summary"];
  };

  return {
    version: "1.0",
    baseSha,
    headSha,
    operations: parsed.operations,
    summary: parsed.summary,
  };
}
