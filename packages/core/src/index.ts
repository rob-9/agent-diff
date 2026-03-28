// Diff parsing (still useful as a utility)
export { parseDiff, summarizeDiff, countDiffLines } from "./parser.js";
export type { ParsedDiff, ParsedFile, Hunk } from "./types.js";

// LLM-based diff analysis (optional, requires API key)
export { analyze } from "./analyzer.js";
export { renderTerminal, renderMarkdown, renderAnnotations } from "./renderer.js";
export type { LogicDiff, LogicOperation, DiffSpan, AnalyzerOptions } from "./types.js";

// Session parsing and trace analysis
export { parseSession, listSessions, resolveProjectDir } from "./session.js";
export type { Session, TraceEvent, ToolCallEvent, TextEvent, UserMessageEvent, SessionSummary } from "./session.js";
export { analyzeTrace } from "./trace.js";
export type { TraceAnalysis, TraceStep, FileActivity, Warning, TraceStats, StepCategory } from "./trace.js";
export { renderTraceTerminal, renderTraceMarkdown, renderSessionListTerminal } from "./trace-renderer.js";
