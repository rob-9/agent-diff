export interface ParsedDiff {
  files: ParsedFile[];
}

export interface ParsedFile {
  path: string;
  status: "added" | "removed" | "modified" | "renamed";
  oldPath?: string;
  hunks: Hunk[];
}

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  content: string;
}

/**
 * Parses unified diff format (output of `git diff`) into structured data.
 */
export function parseDiff(raw: string): ParsedDiff {
  const files: ParsedFile[] = [];
  const lines = raw.split("\n");
  let i = 0;

  while (i < lines.length) {
    // Look for diff header
    if (!lines[i].startsWith("diff --git")) {
      i++;
      continue;
    }

    const file = parseFile(lines, i);
    if (file) {
      files.push(file.parsed);
      i = file.nextIndex;
    } else {
      i++;
    }
  }

  return { files };
}

function parseFile(
  lines: string[],
  start: number
): { parsed: ParsedFile; nextIndex: number } | null {
  const diffLine = lines[start];
  // Extract paths from "diff --git a/path b/path"
  const match = diffLine.match(/^diff --git a\/(.+) b\/(.+)$/);
  if (!match) return null;

  const oldPath = match[1];
  const newPath = match[2];
  let i = start + 1;

  // Determine file status from subsequent lines
  let status: ParsedFile["status"] = "modified";
  while (i < lines.length && !lines[i].startsWith("diff --git") && !lines[i].startsWith("@@")) {
    if (lines[i].startsWith("new file")) {
      status = "added";
    } else if (lines[i].startsWith("deleted file")) {
      status = "removed";
    } else if (lines[i].startsWith("rename from")) {
      status = "renamed";
    }
    i++;
  }

  // Parse hunks
  const hunks: Hunk[] = [];
  while (i < lines.length && !lines[i].startsWith("diff --git")) {
    if (lines[i].startsWith("@@")) {
      const hunk = parseHunk(lines, i);
      if (hunk) {
        hunks.push(hunk.parsed);
        i = hunk.nextIndex;
        continue;
      }
    }
    i++;
  }

  const parsed: ParsedFile = {
    path: newPath,
    status,
    hunks,
  };
  if (status === "renamed" && oldPath !== newPath) {
    parsed.oldPath = oldPath;
  }

  return { parsed, nextIndex: i };
}

function parseHunk(
  lines: string[],
  start: number
): { parsed: Hunk; nextIndex: number } | null {
  const header = lines[start];
  const match = header.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
  if (!match) return null;

  const oldStart = parseInt(match[1], 10);
  const oldLines = match[2] !== undefined ? parseInt(match[2], 10) : 1;
  const newStart = parseInt(match[3], 10);
  const newLines = match[4] !== undefined ? parseInt(match[4], 10) : 1;

  let i = start + 1;
  const contentLines: string[] = [];

  while (i < lines.length) {
    const line = lines[i];
    if (
      line.startsWith("diff --git") ||
      line.startsWith("@@")
    ) {
      break;
    }
    // Include +, -, space, and "\ No newline" lines
    if (
      line.startsWith("+") ||
      line.startsWith("-") ||
      line.startsWith(" ") ||
      line.startsWith("\\")
    ) {
      contentLines.push(line);
    } else if (line === "") {
      // Empty line in context — treat as context line
      contentLines.push(" ");
    } else {
      break;
    }
    i++;
  }

  return {
    parsed: {
      oldStart,
      oldLines,
      newStart,
      newLines,
      content: contentLines.join("\n"),
    },
    nextIndex: i,
  };
}

/**
 * Returns a compact summary of the diff suitable for LLM input.
 * Truncates very large diffs to stay within token budgets.
 */
export function summarizeDiff(diff: ParsedDiff, maxLines: number = 2000): string {
  const parts: string[] = [];
  let totalLines = 0;

  for (const file of diff.files) {
    const header = `--- ${file.status.toUpperCase()}: ${file.path}${file.oldPath ? ` (from ${file.oldPath})` : ""} ---`;
    parts.push(header);
    totalLines++;

    for (const hunk of file.hunks) {
      const hunkLines = hunk.content.split("\n");
      if (totalLines + hunkLines.length > maxLines) {
        parts.push(`  [truncated: ${hunkLines.length} more lines in this hunk]`);
        totalLines++;
        break;
      }
      parts.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`);
      parts.push(hunk.content);
      totalLines += hunkLines.length + 1;
    }

    if (totalLines >= maxLines) {
      parts.push(`\n[diff truncated at ${maxLines} lines — ${diff.files.length - diff.files.indexOf(file) - 1} more files not shown]`);
      break;
    }
  }

  return parts.join("\n");
}

/**
 * Count total diff lines for cost estimation.
 */
export function countDiffLines(diff: ParsedDiff): number {
  let count = 0;
  for (const file of diff.files) {
    for (const hunk of file.hunks) {
      count += hunk.content.split("\n").length;
    }
  }
  return count;
}
