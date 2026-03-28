export { parseDiff, summarizeDiff, countDiffLines } from "./parser.js";
export { analyze } from "./analyzer.js";
export {
  renderTerminal,
  renderMarkdown,
  renderAnnotations,
} from "./renderer.js";
export type {
  LogicDiff,
  LogicOperation,
  DiffSpan,
  ParsedDiff,
  ParsedFile,
  Hunk,
  AnalyzerOptions,
} from "./types.js";
