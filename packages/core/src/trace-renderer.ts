import { TraceAnalysis, TraceStep, FileActivity, Warning, StepCategory } from "./trace.js";
import { SessionSummary } from "./session.js";

// ── ANSI colors ──

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
};

const CATEGORY_STYLE: Record<StepCategory, { icon: string; color: string }> = {
  explore:     { icon: "🔍", color: C.blue },
  edit:        { icon: "✏️ ", color: C.green },
  test:        { icon: "🧪", color: C.magenta },
  build:       { icon: "📦", color: C.yellow },
  git:         { icon: "🔀", color: C.cyan },
  shell:       { icon: "💻", color: C.white },
  communicate: { icon: "💬", color: C.dim },
};

// ── Terminal renderer ──

export function renderTraceTerminal(trace: TraceAnalysis): string {
  const lines: string[] = [];
  const { session, steps, fileActivity, warnings, stats } = trace;

  // Header
  lines.push("");
  lines.push(`${C.bold}${C.magenta}Agent Trace${C.reset}  ${C.dim}${session.slug}${C.reset}`);
  lines.push(`${C.dim}Session:${C.reset} ${session.id.slice(0, 8)}  ${C.dim}Branch:${C.reset} ${session.branch}  ${C.dim}Duration:${C.reset} ${formatDuration(session.duration)}`);
  lines.push("");
  lines.push(`${C.bold}Prompt:${C.reset} ${session.prompt.slice(0, 120)}${session.prompt.length > 120 ? "..." : ""}`);

  // Warnings
  if (warnings.length > 0) {
    lines.push("");
    lines.push(`${C.red}${C.bold}⚠ ${warnings.length} warning${warnings.length > 1 ? "s" : ""}${C.reset}`);
    for (const w of warnings) {
      lines.push(`  ${C.red}• ${w.message}${C.reset}`);
    }
  }

  // Stats bar
  lines.push("");
  lines.push(
    `${C.dim}${stats.totalSteps} steps · ${stats.filesRead} read · ${stats.filesEdited} edited · ${stats.filesCreated} created · ${stats.bashCommands} commands · ${stats.userMessages} user messages${C.reset}`
  );

  // Steps
  lines.push("");
  lines.push(`${C.dim}${"─".repeat(70)}${C.reset}`);
  lines.push(`${C.bold}Execution Trace${C.reset}`);
  lines.push(`${C.dim}${"─".repeat(70)}${C.reset}`);

  let lastCategory: StepCategory | null = null;
  for (const step of steps) {
    // Add spacing between category transitions
    if (lastCategory !== null && step.category !== lastCategory) {
      lines.push("");
    }
    lastCategory = step.category;

    const style = CATEGORY_STYLE[step.category];
    const time = formatTime(step.timestamp);
    lines.push(
      `${C.dim}${time}${C.reset}  ${style.icon} ${style.color}${step.action}${C.reset}`
    );
  }

  // File activity
  lines.push("");
  lines.push(`${C.dim}${"─".repeat(70)}${C.reset}`);
  lines.push(`${C.bold}File Activity${C.reset}`);
  lines.push(`${C.dim}${"─".repeat(70)}${C.reset}`);

  const edited = fileActivity.filter((f) => f.edited || f.created);
  const readOnly = fileActivity.filter((f) => f.read && !f.edited && !f.created);

  if (edited.length > 0) {
    lines.push(`${C.bold}Modified/Created:${C.reset}`);
    for (const fa of edited) {
      const flags: string[] = [];
      if (fa.created) flags.push(`${C.green}created${C.reset}`);
      else flags.push(`${C.yellow}edited${C.reset}`);
      if (fa.readBeforeEdit) flags.push(`${C.dim}read first${C.reset}`);
      if (fa.edited && !fa.created && !fa.readBeforeEdit) {
        flags.push(`${C.red}NOT read first ⚠${C.reset}`);
      }
      lines.push(`  ${C.cyan}${fa.file}${C.reset}  ${flags.join(" · ")}`);
    }
  }

  if (readOnly.length > 0) {
    lines.push(`${C.bold}Read only (context gathering):${C.reset}`);
    for (const fa of readOnly) {
      lines.push(`  ${C.dim}${fa.file}${C.reset}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

// ── Markdown renderer ──

export function renderTraceMarkdown(trace: TraceAnalysis): string {
  const lines: string[] = [];
  const { session, steps, fileActivity, warnings, stats } = trace;

  lines.push("## Agent Trace");
  lines.push("");
  lines.push(`**Prompt:** ${session.prompt.slice(0, 200)}${session.prompt.length > 200 ? "..." : ""}`);
  lines.push("");
  lines.push(`\`${session.branch}\` · ${formatDuration(session.duration)} · ${stats.totalSteps} steps · ${stats.filesRead} read · ${stats.filesEdited} edited · ${stats.filesCreated} created`);

  if (warnings.length > 0) {
    lines.push("");
    lines.push("### Warnings");
    for (const w of warnings) {
      lines.push(`- ⚠️ ${w.message}`);
    }
  }

  lines.push("");
  lines.push("### Execution Trace");
  lines.push("");
  lines.push("| # | Time | Action |");
  lines.push("|---|------|--------|");
  for (const step of steps) {
    const icon = CATEGORY_STYLE[step.category].icon;
    lines.push(`| ${step.index + 1} | ${formatTime(step.timestamp)} | ${icon} ${step.action} |`);
  }

  const edited = fileActivity.filter((f) => f.edited || f.created);
  const readOnly = fileActivity.filter((f) => f.read && !f.edited && !f.created);

  if (edited.length > 0) {
    lines.push("");
    lines.push("### Files Modified");
    lines.push("");
    lines.push("| File | Status | Read First? |");
    lines.push("|------|--------|-------------|");
    for (const fa of edited) {
      const status = fa.created ? "created" : "edited";
      const readFirst = fa.readBeforeEdit ? "✅" : (fa.created ? "—" : "⚠️ No");
      lines.push(`| \`${fa.file}\` | ${status} | ${readFirst} |`);
    }
  }

  if (readOnly.length > 0) {
    lines.push("");
    lines.push("<details><summary>Files read for context (" + readOnly.length + ")</summary>");
    lines.push("");
    for (const fa of readOnly) {
      lines.push(`- \`${fa.file}\``);
    }
    lines.push("");
    lines.push("</details>");
  }

  return lines.join("\n");
}

// ── Session list renderer ──

export function renderSessionListTerminal(sessions: SessionSummary[]): string {
  const lines: string[] = [];
  lines.push("");
  lines.push(`${C.bold}${C.magenta}Agent Sessions${C.reset}  ${C.dim}(${sessions.length} found)${C.reset}`);
  lines.push(`${C.dim}${"─".repeat(70)}${C.reset}`);

  for (const s of sessions) {
    const date = s.startTime ? new Date(s.startTime).toLocaleDateString() : "?";
    const time = s.startTime ? new Date(s.startTime).toLocaleTimeString() : "";
    const size = formatBytes(s.fileSize);
    const prompt = s.prompt.slice(0, 80) + (s.prompt.length > 80 ? "..." : "");

    lines.push(
      `${C.bold}${s.id.slice(0, 8)}${C.reset}  ${C.dim}${date} ${time}${C.reset}  ${C.cyan}${s.branch || "?"}${C.reset}  ${C.dim}${size}${C.reset}`
    );
    lines.push(`  ${C.dim}${s.slug}${C.reset}`);
    lines.push(`  ${prompt}`);
    lines.push("");
  }

  return lines.join("\n");
}

// ── Helpers ──

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "unknown";
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function formatTime(ts: string): string {
  if (!ts) return "     ";
  try {
    const d = new Date(ts);
    return d.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "     ";
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
