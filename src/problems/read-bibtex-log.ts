/** Finds the messages in the log of BibTeX. */
import type { Problem } from "./problem";
import { readPath } from "./problem";

/** The second half of a message, on a line of its own. */
const SECOND_HALF = /^(?:--|while executing-|refers to entry )/u;
/**
 * A message and its place, such as `Repeated entry---line 3 of file refs.bib`.
 * Two dashes are a warning, and three are an error.
 */
const PLACE =
  /^(?<message>.*?)(?: while executing)?-{2,3}(?:line (?<line>\d+) of|while reading) file (?<file>.+)$/u;
/** The lines after an error: the place in the file, and what BibTeX skips. */
const DETAIL = /^(?: :|\(Error may have been|I'm skipping)/u;
/**
 * BibTeX calls this an error, but the PDF is fine and only has an empty list.
 * latexmk treats it as a warning too.
 */
const NO_CITATIONS = String.raw`I found no \citation commands---`;

export const readBibtexLog = (log: string): Problem[] => {
  const lines = log.split("\n");
  const problems: Problem[] = [];
  let index = 0;
  while (index < lines.length) {
    let text = lines[index] ?? "";
    index += 1;
    const next = lines[index] ?? "";
    if (SECOND_HALF.test(next)) {
      text += next.startsWith("--") ? next : ` ${next}`;
      index += 1;
    }
    const isWarning =
      text.startsWith("Warning--") || text.startsWith(NO_CITATIONS);
    if (!isWarning && !text.includes("---")) {
      continue;
    }

    const first = index;
    while (DETAIL.test(lines[index] ?? "")) {
      index += 1;
    }
    const { file, line, message = text } = PLACE.exec(text)?.groups ?? {};
    problems.push({
      details: lines.slice(first, index).join("\n"),
      level: isWarning ? "warning" : "error",
      message,
      source: "bibliographyLog",
      ...(file === undefined ? {} : { file: readPath(file) }),
      ...(line === undefined ? {} : { line: Number(line) }),
    });
  }
  return problems;
};
