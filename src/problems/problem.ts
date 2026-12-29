export interface Problem {
  /** A layout problem is a line or a page that is too full or too empty. */
  level: "error" | "layout" | "warning";
  /** The log that has the message. */
  source: "bibliographyLog" | "log";
  /** The path of the file, relative to the folder of the main file. */
  file?: string;
  line?: number;
  /** The message, as it is in the log. */
  message: string;
  /** More lines of the log that belong to the message. It can be empty. */
  details: string;
}

/**
 * Removes the `./` that the programs write before a path, as in `./main.tex`.
 */
export const readPath = (path: string): string => path.replace(/^\.\//u, "");
