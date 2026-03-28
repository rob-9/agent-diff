// Diff parsing utility
export { parseDiff, summarizeDiff, countDiffLines } from "./parser.js";
export type { ParsedDiff, ParsedFile, Hunk } from "./parser.js";

// Session parsing and trace analysis
export { parseSession, listSessions, resolveProjectDir } from "./session.js";
export type { Session, TraceEvent, ToolCallEvent, TextEvent, UserMessageEvent, SessionSummary } from "./session.js";
export { analyzeTrace } from "./trace.js";
export type { TraceAnalysis, TraceStep, FileActivity, Warning, TraceStats, StepCategory } from "./trace.js";
export { renderTraceTerminal, renderTraceMarkdown, renderSessionListTerminal } from "./trace-renderer.js";
