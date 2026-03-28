import { LogicDiff, LogicOperation, DiffSpan } from "./types.js";

// ── Terminal (ANSI) renderer ──

const COLORS = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  underline: "\x1b[4m",

  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",

  bgRed: "\x1b[41m",
  bgGreen: "\x1b[42m",
  bgYellow: "\x1b[43m",
  bgBlue: "\x1b[44m",
};

const CATEGORY_COLORS: Record<LogicOperation["category"], string> = {
  behavioral: COLORS.green,
  structural: COLORS.blue,
  configuration: COLORS.yellow,
  cosmetic: COLORS.dim,
  test: COLORS.cyan,
};

const CATEGORY_BADGES: Record<LogicOperation["category"], string> = {
  behavioral: "BEHAVIORAL",
  structural: "STRUCTURAL",
  configuration: "CONFIG",
  cosmetic: "COSMETIC",
  test: "TEST",
};

export function renderTerminal(ld: LogicDiff): string {
  const lines: string[] = [];

  // Header
  lines.push("");
  lines.push(
    `${COLORS.bold}${COLORS.magenta}Logic Diff${COLORS.reset}  ${COLORS.dim}${ld.baseSha.slice(0, 7)}..${ld.headSha.slice(0, 7)}${COLORS.reset}`
  );
  lines.push(
    `${COLORS.bold}${ld.summary.intent}${COLORS.reset}`
  );

  // Summary metadata
  const catColor = getCategoryColor(ld.summary.category);
  lines.push(
    `${catColor}${ld.summary.category.toUpperCase()}${COLORS.reset}  ${COLORS.dim}${ld.operations.length} operations${COLORS.reset}`
  );

  if (ld.summary.riskAreas.length > 0) {
    lines.push(
      `${COLORS.yellow}Risk areas:${COLORS.reset} ${ld.summary.riskAreas.join(", ")}`
    );
  }
  if (ld.summary.tradeoffs.length > 0) {
    lines.push(
      `${COLORS.dim}Tradeoffs:${COLORS.reset} ${ld.summary.tradeoffs.join("; ")}`
    );
  }

  lines.push("");
  lines.push(`${COLORS.dim}${"─".repeat(70)}${COLORS.reset}`);

  // Operations
  for (let i = 0; i < ld.operations.length; i++) {
    const op = ld.operations[i];
    const color = CATEGORY_COLORS[op.category];
    const badge = CATEGORY_BADGES[op.category];
    const confidence = Math.round(op.confidence * 100);
    const confColor = confidence >= 80 ? COLORS.green : confidence >= 50 ? COLORS.yellow : COLORS.red;

    lines.push("");
    lines.push(
      `${COLORS.bold}${i + 1}. ${op.label}${COLORS.reset}  ${color}[${badge}]${COLORS.reset}  ${confColor}${confidence}%${COLORS.reset}`
    );
    lines.push(`   ${COLORS.dim}${op.description}${COLORS.reset}`);

    // File spans
    const fileGroups = groupSpansByFile(op.spans);
    for (const [file, spans] of fileGroups) {
      const spanStr = spans
        .map((s) => {
          const sideIcon = s.side === "added" ? "+" : s.side === "removed" ? "-" : "~";
          return `${sideIcon}L${s.startLine}-${s.endLine}`;
        })
        .join(", ");
      lines.push(`   ${COLORS.cyan}${file}${COLORS.reset} ${COLORS.dim}${spanStr}${COLORS.reset}`);
    }

    if (op.dependsOn.length > 0) {
      lines.push(
        `   ${COLORS.dim}depends on: ${op.dependsOn.join(", ")}${COLORS.reset}`
      );
    }
  }

  // Reading order
  lines.push("");
  lines.push(`${COLORS.dim}${"─".repeat(70)}${COLORS.reset}`);
  const order = ld.operations.map((_, i) => i + 1).join(" → ");
  lines.push(`${COLORS.bold}Reading order:${COLORS.reset} ${order}`);
  lines.push("");

  return lines.join("\n");
}

// ── Markdown renderer (for GitHub PR comments / Check Runs) ──

export function renderMarkdown(ld: LogicDiff): string {
  const lines: string[] = [];

  lines.push(`## Logic Diff`);
  lines.push("");
  lines.push(`**${ld.summary.intent}**`);
  lines.push("");
  lines.push(
    `\`${ld.summary.category.toUpperCase()}\` · ${ld.operations.length} operations · \`${ld.baseSha.slice(0, 7)}..${ld.headSha.slice(0, 7)}\``
  );
  lines.push("");

  if (ld.summary.riskAreas.length > 0) {
    lines.push(`> **Risk areas:** ${ld.summary.riskAreas.join(", ")}`);
  }
  if (ld.summary.tradeoffs.length > 0) {
    lines.push(`> **Tradeoffs:** ${ld.summary.tradeoffs.join("; ")}`);
  }
  if (ld.summary.riskAreas.length > 0 || ld.summary.tradeoffs.length > 0) {
    lines.push("");
  }

  // Operations table
  lines.push("| # | Operation | Category | Files | Confidence |");
  lines.push("|---|-----------|----------|-------|------------|");

  for (let i = 0; i < ld.operations.length; i++) {
    const op = ld.operations[i];
    const files = uniqueFiles(op.spans);
    const conf = `${Math.round(op.confidence * 100)}%`;
    lines.push(
      `| ${i + 1} | ${op.label} | \`${op.category}\` | ${files.join(", ")} | ${conf} |`
    );
  }

  lines.push("");
  lines.push(
    `**Reading order:** ${ld.operations.map((_, i) => i + 1).join(" → ")}`
  );
  lines.push("");

  // Detail sections
  for (let i = 0; i < ld.operations.length; i++) {
    const op = ld.operations[i];
    lines.push(`<details>`);
    lines.push(`<summary><strong>${i + 1}. ${op.label}</strong> <code>${op.category}</code></summary>`);
    lines.push("");
    lines.push(op.description);
    lines.push("");

    if (op.spans.length > 0) {
      lines.push("| File | Lines | Side | Role |");
      lines.push("|------|-------|------|------|");
      for (const span of op.spans) {
        lines.push(
          `| \`${span.file}\` | ${span.startLine}-${span.endLine} | ${span.side} | ${span.role} |`
        );
      }
    }

    if (op.dependsOn.length > 0) {
      lines.push("");
      lines.push(`*Depends on: ${op.dependsOn.join(", ")}*`);
    }

    lines.push("");
    lines.push(`</details>`);
    lines.push("");
  }

  if (ld.provenance) {
    lines.push("---");
    lines.push(
      `*Generated by Logic Diff · Agent: ${ld.provenance.agent}${ld.provenance.model ? ` (${ld.provenance.model})` : ""}*`
    );
  }

  return lines.join("\n");
}

/**
 * Generate GitHub Check Run annotations from a LogicDiff.
 * Returns objects suitable for the GitHub Checks API.
 */
export function renderAnnotations(
  ld: LogicDiff
): Array<{
  path: string;
  start_line: number;
  end_line: number;
  annotation_level: "notice";
  title: string;
  message: string;
}> {
  const annotations: Array<{
    path: string;
    start_line: number;
    end_line: number;
    annotation_level: "notice";
    title: string;
    message: string;
  }> = [];

  for (const op of ld.operations) {
    for (const span of op.spans) {
      if (span.side === "removed") continue; // Annotations only work on new file lines
      annotations.push({
        path: span.file,
        start_line: span.startLine,
        end_line: span.endLine,
        annotation_level: "notice",
        title: `Op: ${op.label}`,
        message: `[${op.category}] ${op.description}`,
      });
    }
  }

  // GitHub limits to 50 annotations per API call
  return annotations.slice(0, 50);
}

// ── Helpers ──

function groupSpansByFile(spans: DiffSpan[]): Map<string, DiffSpan[]> {
  const map = new Map<string, DiffSpan[]>();
  for (const span of spans) {
    const existing = map.get(span.file);
    if (existing) {
      existing.push(span);
    } else {
      map.set(span.file, [span]);
    }
  }
  return map;
}

function uniqueFiles(spans: DiffSpan[]): string[] {
  return [...new Set(spans.map((s) => `\`${s.file}\``))];
}

function getCategoryColor(cat: string): string {
  switch (cat) {
    case "feature": return COLORS.green;
    case "bugfix": return COLORS.red;
    case "refactor": return COLORS.blue;
    case "perf": return COLORS.yellow;
    case "infra": return COLORS.magenta;
    case "test": return COLORS.cyan;
    default: return COLORS.white;
  }
}
