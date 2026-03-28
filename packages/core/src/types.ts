export interface LogicDiff {
  version: "1.0";
  pr?: { owner: string; repo: string; number: number };
  baseSha: string;
  headSha: string;
  operations: LogicOperation[];
  summary: {
    intent: string;
    category: "feature" | "bugfix" | "refactor" | "perf" | "infra" | "test";
    riskAreas: string[];
    tradeoffs: string[];
  };
  provenance?: {
    agent: string;
    model?: string;
    taskDescription?: string;
  };
}

export interface LogicOperation {
  id: string;
  label: string;
  description: string;
  category: "structural" | "behavioral" | "configuration" | "cosmetic" | "test";
  spans: DiffSpan[];
  dependsOn: string[];
  confidence: number;
}

export interface DiffSpan {
  file: string;
  startLine: number;
  endLine: number;
  side: "added" | "removed" | "modified";
  role: "definition" | "callsite" | "import" | "config" | "test";
}

// Intermediate types used by the diff parser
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

export interface AnalyzerOptions {
  apiKey: string;
  model?: string;
  maxDiffLines?: number;
  commitMessages?: string[];
}
