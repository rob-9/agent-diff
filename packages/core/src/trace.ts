import { Session, TraceEvent, ToolCallEvent } from "./session.js";

// ── Trace analysis data model ──

export interface TraceAnalysis {
  session: {
    id: string;
    slug: string;
    branch: string;
    duration: number; // seconds
    prompt: string;
  };
  steps: TraceStep[];
  fileActivity: FileActivity[];
  warnings: Warning[];
  stats: TraceStats;
}

export interface TraceStep {
  index: number;
  timestamp: string;
  action: string;     // human-readable: "Read auth.ts", "Search for 'session'"
  category: StepCategory;
  files: string[];
  detail?: string;    // command output snippet, search pattern, etc.
}

export type StepCategory =
  | "explore"    // Read, Glob, Grep, Agent(Explore)
  | "edit"       // Write, Edit
  | "test"       // Bash commands that look like test runs
  | "build"      // Bash commands that look like build/install
  | "git"        // Bash commands that are git operations
  | "shell"      // Other Bash commands
  | "communicate"; // text output to user

export interface FileActivity {
  file: string;
  read: boolean;
  searched: boolean;
  edited: boolean;
  created: boolean;
  deleted: boolean;
  readBeforeEdit: boolean;
}

export interface Warning {
  type: "edited_without_reading" | "deleted_without_reading" | "large_blind_write" | "test_failure_unresolved";
  message: string;
  file?: string;
  stepIndex?: number;
}

export interface TraceStats {
  totalSteps: number;
  byCategory: Record<StepCategory, number>;
  filesRead: number;
  filesEdited: number;
  filesCreated: number;
  bashCommands: number;
  userMessages: number;
}

// ── Analysis engine ──

export function analyzeTrace(session: Session): TraceAnalysis {
  const steps = buildSteps(session.events);
  const fileActivity = buildFileActivity(steps, session.events);
  const warnings = detectWarnings(fileActivity, steps);
  const stats = computeStats(steps, session.events);

  const start = new Date(session.startTime).getTime();
  const end = new Date(session.endTime).getTime();

  return {
    session: {
      id: session.id,
      slug: session.slug,
      branch: session.branch,
      duration: Math.round((end - start) / 1000),
      prompt: session.prompt,
    },
    steps,
    fileActivity,
    warnings,
    stats,
  };
}

// ── Step extraction ──

function buildSteps(events: TraceEvent[]): TraceStep[] {
  const steps: TraceStep[] = [];
  let index = 0;

  for (const event of events) {
    if (event.type === "tool_call") {
      const step = toolCallToStep(event, index);
      if (step) {
        steps.push(step);
        index++;
      }
    }
  }

  return steps;
}

function toolCallToStep(event: ToolCallEvent, index: number): TraceStep | null {
  const { name, input, timestamp } = event;

  switch (name) {
    case "Read": {
      const file = extractPath(input.file_path);
      return {
        index, timestamp, files: [file],
        action: `Read ${file}`,
        category: "explore",
      };
    }
    case "Glob": {
      const pattern = String(input.pattern ?? "");
      const path = input.path ? ` in ${extractPath(input.path)}` : "";
      return {
        index, timestamp, files: [],
        action: `Search files matching "${pattern}"${path}`,
        category: "explore",
        detail: pattern,
      };
    }
    case "Grep": {
      const pattern = String(input.pattern ?? "");
      const path = input.path ? ` in ${extractPath(input.path)}` : "";
      return {
        index, timestamp, files: [],
        action: `Search for "${pattern}"${path}`,
        category: "explore",
        detail: pattern,
      };
    }
    case "Write": {
      const file = extractPath(input.file_path);
      return {
        index, timestamp, files: [file],
        action: `Create ${file}`,
        category: "edit",
      };
    }
    case "Edit": {
      const file = extractPath(input.file_path);
      return {
        index, timestamp, files: [file],
        action: `Edit ${file}`,
        category: "edit",
      };
    }
    case "Bash": {
      const cmd = String(input.command ?? "");
      const category = categorizeBashCommand(cmd);
      const files = extractFilesFromBash(cmd);
      return {
        index, timestamp, files,
        action: describeBashCommand(cmd),
        category,
        detail: cmd.length > 200 ? cmd.slice(0, 200) + "..." : cmd,
      };
    }
    case "Agent": {
      const desc = String(input.description ?? "agent task");
      return {
        index, timestamp, files: [],
        action: `Spawn agent: ${desc}`,
        category: "explore",
        detail: String(input.prompt ?? "").slice(0, 200),
      };
    }
    default:
      return null;
  }
}

// ── File activity tracking ──

function buildFileActivity(steps: TraceStep[], events: TraceEvent[]): FileActivity[] {
  const files = new Map<string, FileActivity>();

  const getOrCreate = (file: string): FileActivity => {
    let entry = files.get(file);
    if (!entry) {
      entry = { file, read: false, searched: false, edited: false, created: false, deleted: false, readBeforeEdit: false };
      files.set(file, entry);
    }
    return entry;
  };

  for (const event of events) {
    if (event.type !== "tool_call") continue;

    switch (event.name) {
      case "Read": {
        const file = extractPath(event.input.file_path);
        getOrCreate(file).read = true;
        break;
      }
      case "Grep":
      case "Glob": {
        // Mark searched files from results if we had them
        // For now, just note the search happened
        break;
      }
      case "Write": {
        const file = extractPath(event.input.file_path);
        const entry = getOrCreate(file);
        entry.created = true;
        entry.edited = true;
        entry.readBeforeEdit = entry.read;
        break;
      }
      case "Edit": {
        const file = extractPath(event.input.file_path);
        const entry = getOrCreate(file);
        entry.edited = true;
        entry.readBeforeEdit = entry.read;
        break;
      }
      case "Bash": {
        const cmd = String(event.input.command ?? "");
        if (/\brm\b/.test(cmd)) {
          const rmFiles = extractFilesFromBash(cmd);
          for (const f of rmFiles) {
            getOrCreate(f).deleted = true;
          }
        }
        break;
      }
    }
  }

  return [...files.values()].sort((a, b) => a.file.localeCompare(b.file));
}

// ── Warning detection ──

function detectWarnings(fileActivity: FileActivity[], steps: TraceStep[]): Warning[] {
  const warnings: Warning[] = [];

  for (const fa of fileActivity) {
    if (fa.edited && !fa.created && !fa.readBeforeEdit) {
      warnings.push({
        type: "edited_without_reading",
        message: `${fa.file} was edited without being read first`,
        file: fa.file,
      });
    }
    if (fa.deleted && !fa.read) {
      warnings.push({
        type: "deleted_without_reading",
        message: `${fa.file} was deleted without being read first`,
        file: fa.file,
      });
    }
  }

  return warnings;
}

// ── Stats ──

function computeStats(steps: TraceStep[], events: TraceEvent[]): TraceStats {
  const byCategory: Record<StepCategory, number> = {
    explore: 0, edit: 0, test: 0, build: 0, git: 0, shell: 0, communicate: 0,
  };

  for (const step of steps) {
    byCategory[step.category]++;
  }

  const filesRead = new Set<string>();
  const filesEdited = new Set<string>();
  const filesCreated = new Set<string>();
  let bashCommands = 0;
  let userMessages = 0;

  for (const event of events) {
    if (event.type === "tool_call") {
      if (event.name === "Read") filesRead.add(extractPath(event.input.file_path));
      if (event.name === "Edit") filesEdited.add(extractPath(event.input.file_path));
      if (event.name === "Write") filesCreated.add(extractPath(event.input.file_path));
      if (event.name === "Bash") bashCommands++;
    }
    if (event.type === "user_message") userMessages++;
  }

  return {
    totalSteps: steps.length,
    byCategory,
    filesRead: filesRead.size,
    filesEdited: filesEdited.size,
    filesCreated: filesCreated.size,
    bashCommands,
    userMessages,
  };
}

// ── Helpers ──

function extractPath(input: unknown): string {
  const raw = String(input ?? "");
  const home = process.env.HOME ?? "";
  return home && raw.startsWith(home) ? raw.slice(home.length + 1) : raw;
}

function categorizeBashCommand(cmd: string): StepCategory {
  const trimmed = cmd.trim();
  if (/^git\b/.test(trimmed)) return "git";
  if (/\b(npm test|pnpm test|jest|vitest|pytest|cargo test|go test|make test)\b/.test(trimmed)) return "test";
  if (/\b(npm install|pnpm install|yarn|pip install|cargo build|make|tsc|pnpm build|npm run build)\b/.test(trimmed)) return "build";
  return "shell";
}

function describeBashCommand(cmd: string): string {
  const trimmed = cmd.trim().split("\n")[0];
  if (trimmed.length <= 80) return `Run: ${trimmed}`;
  return `Run: ${trimmed.slice(0, 77)}...`;
}

function extractFilesFromBash(cmd: string): string[] {
  // Best-effort extraction of file paths from bash commands
  const matches = cmd.match(/(?:^|\s)((?:\.\/|\/|[a-zA-Z])[^\s;|&>]+\.[a-zA-Z]{1,10})\b/g);
  if (!matches) return [];
  return matches.map((m) => m.trim()).filter((m) => !m.startsWith("-"));
}
