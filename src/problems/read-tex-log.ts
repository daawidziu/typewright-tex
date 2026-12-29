/**
 * Finds the messages in the log of pdfTeX.
 *
 * An error starts with its place, `./main.tex:12: Undefined control sequence.`
 * Other messages have only a line. Their file is the one that pdfTeX was
 * reading: it prints `(./chapters/intro.tex` when it opens a file, and `)` when
 * it closes it.
 */
import type { Problem } from "./problem";
import { readPath } from "./problem";

const PLACED_ERROR =
  /^(?<file>(?:\.{1,2})?\/.+?):(?<line>\d+): (?<message>.+)$/u;
const ERROR = /^! ?(?<message>.+)$/u;
const WARNING =
  /^(?:(?:LaTeX|pdfTeX|(?:Class|Package) \S+)(?: \S+)? [Ww]arning\b|Missing character: )/u;
const LAYOUT = /^(?:Over|Under)full \\[hv]box /u;

/** The next line of a long message: `(hyperref)      removing …`. */
const CONTINUATION = /^(?:\([^()]+\))? {2,}(?<text>\S.*)$/u;
const LINE = /(?:on input line|at lines?) (?<line>\d+)/u;
/**
 * Where TeX was in the document. The next line has the rest of the source line.
 */
const CONTEXT = /^l\.(?<line>\d+) /u;
/** TeX prints the text that has no end on the next line, and then the error. */
const RUNAWAY = /^Runaway \w+\?$/u;

/** A file that opens, another bracket that opens, or one that closes. */
const BRACKET =
  /\((?<file>(?:\.{1,2})?\/.+?\.\w+(?=[\s()[\]{}<>]|$))|(?<open>\()|\)/gu;

type Start = Omit<Problem, "details" | "source">;

/**
 * Reads the first line of a message, or returns undefined if this isn't one.
 */
const readStart = (text: string): Start | undefined => {
  const placed = PLACED_ERROR.exec(text)?.groups;
  if (placed !== undefined) {
    const { file = "", line, message = "" } = placed;
    return {
      file: readPath(file),
      level: "error",
      line: Number(line),
      message: message.trim(),
    };
  }
  const error = ERROR.exec(text)?.groups?.message;
  if (error !== undefined) {
    return { level: "error", message: error.trim() };
  }
  if (WARNING.test(text)) {
    return { level: "warning", message: text };
  }
  return LAYOUT.test(text) ? { level: "layout", message: text } : undefined;
};

/** The index of the line that says where TeX was, if this message has one. */
const findContext = (lines: string[], from: number): number | undefined => {
  for (const [offset, text] of lines.slice(from).entries()) {
    if (CONTEXT.test(text)) {
      return from + offset;
    }
    if (readStart(text) !== undefined) {
      return undefined;
    }
  }
  return undefined;
};

/** The index after a message that starts before `from`. */
const findEnd = (
  lines: string[],
  from: number,
  level: Problem["level"]
): number => {
  const context = findContext(lines, from);
  if (level === "warning") {
    // A warning ends with its place, without an empty line after it.
    return context === undefined ? from : context + 1;
  }
  const blank = lines.indexOf("", context ?? from);
  return blank === -1 ? lines.length : blank;
};

/** Keeps track of the open files. A bracket that isn't a file is undefined. */
const followBrackets = (open: (string | undefined)[], text: string): void => {
  for (const { 0: bracket, groups } of text.matchAll(BRACKET)) {
    if (bracket === ")") {
      open.pop();
    } else {
      open.push(groups?.file);
    }
  }
};

export const readTexLog = (log: string): Problem[] => {
  const lines = log.split("\n");
  const problems: Problem[] = [];
  const open: (string | undefined)[] = [];
  let runaway: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const text = lines[index] ?? "";
    const start = readStart(text);
    index += 1;
    if (RUNAWAY.test(text)) {
      runaway = [text, lines[index] ?? ""];
      index += 1;
    } else if (start === undefined) {
      followBrackets(open, text);
    } else {
      let { message } = start;
      for (
        let more = CONTINUATION.exec(lines[index] ?? "");
        more !== null;
        more = CONTINUATION.exec(lines[index] ?? "")
      ) {
        message += ` ${more.groups?.text}`;
        index += 1;
      }
      const end = findEnd(lines, index, start.level);
      const details = [...runaway, ...lines.slice(index, end)];
      const file = start.file ?? open.findLast((path) => path !== undefined);
      const line =
        start.line ??
        LINE.exec(message)?.groups?.line ??
        details
          .map((detail) => CONTEXT.exec(detail)?.groups?.line)
          .find(Boolean);
      problems.push({
        details: details.join("\n").trimEnd(),
        level: start.level,
        message,
        source: "log",
        ...(file === undefined ? {} : { file: readPath(file) }),
        ...(line === undefined ? {} : { line: Number(line) }),
      });
      runaway = [];
      index = end;
    }
  }
  return problems;
};
