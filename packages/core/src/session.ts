import { readFileSync, readdirSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";

// ── Session data model ──

export interface Session {
  id: string;
  slug: string;
  cwd: string;
  branch: string;
  startTime: string;
  endTime: string;
  prompt: string;
  events: TraceEvent[];
}

export type TraceEvent =
  | ToolCallEvent
  | TextEvent
  | UserMessageEvent;

export interface ToolCallEvent {
  type: "tool_call";
  timestamp: string;
  name: string;
  input: Record<string, unknown>;
  toolUseId: string;
}

export interface TextEvent {
  type: "text";
  timestamp: string;
  role: "assistant";
  text: string;
}

export interface UserMessageEvent {
  type: "user_message";
  timestamp: string;
  text: string;
}

// ── Raw JSONL shapes ──

interface RawLine {
  type: "user" | "assistant" | "file-history-snapshot" | "progress";
  timestamp?: string;
  sessionId?: string;
  gitBranch?: string;
  cwd?: string;
  slug?: string;
  message?: {
    role: string;
    content: string | RawContentBlock[];
  };
}

interface RawContentBlock {
  type: "text" | "tool_use" | "tool_result" | "thinking";
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
  id?: string;
  tool_use_id?: string;
  content?: unknown;
}

// ── Parser ──

export function parseSession(filePath: string): Session {
  const raw = readFileSync(filePath, "utf-8");
  const lines = raw.split("\n").filter(Boolean);

  const events: TraceEvent[] = [];
  let sessionId = "";
  let slug = "";
  let cwd = "";
  let branch = "";
  let firstTimestamp = "";
  let lastTimestamp = "";
  let prompt = "";

  for (const line of lines) {
    let obj: RawLine;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (!obj.type || obj.type === "progress" || obj.type === "file-history-snapshot") {
      continue;
    }

    const ts = obj.timestamp ?? "";
    if (!firstTimestamp && ts) firstTimestamp = ts;
    if (ts) lastTimestamp = ts;

    if (obj.sessionId && !sessionId) sessionId = obj.sessionId;
    if (obj.slug && !slug) slug = obj.slug;
    if (obj.cwd && !cwd) cwd = obj.cwd;
    if (obj.gitBranch && !branch) branch = obj.gitBranch;

    if (obj.type === "user") {
      const content = obj.message?.content;
      if (typeof content === "string") {
        if (!prompt) prompt = content;
        events.push({ type: "user_message", timestamp: ts, text: content });
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === "text" && block.text) {
            if (!prompt) prompt = block.text;
            events.push({ type: "user_message", timestamp: ts, text: block.text });
          }
          // tool_result blocks are skipped — they're responses to tool calls
        }
      }
    }

    if (obj.type === "assistant") {
      const content = obj.message?.content;
      if (!Array.isArray(content)) continue;

      for (const block of content) {
        if (block.type === "tool_use" && block.name && block.id) {
          events.push({
            type: "tool_call",
            timestamp: ts,
            name: block.name,
            input: block.input ?? {},
            toolUseId: block.id,
          });
        } else if (block.type === "text" && block.text?.trim()) {
          events.push({
            type: "text",
            timestamp: ts,
            role: "assistant",
            text: block.text,
          });
        }
      }
    }
  }

  return {
    id: sessionId,
    slug,
    cwd,
    branch,
    startTime: firstTimestamp,
    endTime: lastTimestamp,
    prompt,
    events,
  };
}

// ── Discovery ──

export interface SessionSummary {
  id: string;
  slug: string;
  branch: string;
  startTime: string;
  filePath: string;
  fileSize: number;
  prompt: string;
}

/**
 * List sessions in a Claude Code project directory.
 * Reads just enough of each file to extract metadata without full parsing.
 */
export function listSessions(projectDir: string): SessionSummary[] {
  const entries = readdirSync(projectDir).filter((f) => f.endsWith(".jsonl"));
  const summaries: SessionSummary[] = [];

  for (const entry of entries) {
    const filePath = join(projectDir, entry);
    const stat = statSync(filePath);
    const id = entry.replace(".jsonl", "");

    // Read enough of the head to find metadata past any large snapshot lines
    const firstLines = readHead(filePath, 32768);

    let slug = "";
    let branch = "";
    let startTime = "";
    let prompt = "";

    for (const line of firstLines) {
      try {
        const obj: RawLine = JSON.parse(line);
        if (obj.slug && !slug) slug = obj.slug;
        if (obj.gitBranch && !branch) branch = obj.gitBranch;
        if (obj.timestamp && !startTime) startTime = obj.timestamp;
        if (obj.type === "user" && !prompt) {
          const content = obj.message?.content;
          if (typeof content === "string") prompt = content;
          else if (Array.isArray(content)) {
            const text = content.find((b) => b.type === "text");
            if (text?.text) prompt = text.text;
          }
        }
      } catch {
        continue;
      }
    }

    // Skip sessions with no meaningful content
    if (!prompt && !slug) continue;

    summaries.push({
      id,
      slug,
      branch,
      startTime,
      filePath,
      fileSize: stat.size,
      prompt: prompt.slice(0, 200),
    });
  }

  return summaries.sort(
    (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
  );
}

function readHead(filePath: string, bytes: number): string[] {
  const buf = Buffer.alloc(bytes);
  const fd = openSync(filePath, "r");
  const bytesRead = readSync(fd, buf, 0, bytes, 0);
  closeSync(fd);
  const text = buf.subarray(0, bytesRead).toString("utf-8");
  // Drop the last line since it may be truncated
  const lines = text.split("\n");
  lines.pop();
  return lines;
}

/**
 * Resolve the Claude Code project directory for a given working directory.
 * Claude Code stores projects in ~/.claude/projects/ with path-encoded names.
 */
export function resolveProjectDir(cwd: string): string {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  const encoded = cwd.replace(/\//g, "-");
  return join(home, ".claude", "projects", encoded);
}
