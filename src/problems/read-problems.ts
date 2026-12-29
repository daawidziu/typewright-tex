import type { Problem } from "./problem";
import { readBibtexLog } from "./read-bibtex-log";
import { readTexLog } from "./read-tex-log";

export interface Logs {
  /** The log of pdfTeX, `main.log`. */
  log?: string | undefined;
  /** The log of BibTeX, `main.blg`. */
  bibliographyLog?: string | undefined;
}

/**
 * Every error, warning, and layout problem in the logs of a compile, in the
 * order of the logs. An exact repeat appears only once.
 */
export const readProblems = ({
  log = "",
  bibliographyLog = "",
}: Logs): Problem[] => {
  const problems = new Map<string, Problem>();
  for (const problem of [
    ...readTexLog(log),
    ...readBibtexLog(bibliographyLog),
  ]) {
    const { file, level, line, message } = problem;
    const key = JSON.stringify([level, file, line, message]);
    if (!problems.has(key)) {
      problems.set(key, problem);
    }
  }
  return [...problems.values()];
};
