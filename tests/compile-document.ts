import { existsSync } from "node:fs";

import type { CompileResult, TexLive } from "../src/build/compile";
import { compile } from "../src/build/compile";
import type { ProjectFile } from "../src/engine/folder";
import { createFolder } from "../src/engine/folder";
import type { Problem } from "../src/index";
import { readProblems } from "../src/index";
import { openLocalStore } from "../store/open-local-store";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The tests that compile need the store, which GitHub's checks don't have. */
export const hasStore = existsSync(
  new URL("../.work/store/releases", import.meta.url)
);

let texLive: TexLive | undefined;

/** The files of a project, by path. */
export type Files = Record<
  string,
  string | Uint8Array | Omit<ProjectFile, "path">
>;

export interface Compiled extends CompileResult {
  /** The programs that ran, such as `pdflatex bibtex pdflatex(1)`. */
  steps: string;
  problems: Problem[];
  /** The files of the project after the compile. */
  project: Files;
}

const toFile = (content: Files[string]): Omit<ProjectFile, "path"> => {
  if (typeof content === "object" && "load" in content) {
    return content;
  }
  const bytes = typeof content === "string" ? encoder.encode(content) : content;
  return { load: () => bytes, size: bytes.length };
};

export const compileDocument = async (
  files: Files,
  main = "main.tex"
): Promise<Compiled> => {
  texLive ??= await openLocalStore();
  const result = await compile({
    date: new Date("2026-03-01T00:00:00Z"),
    main,
    project: createFolder(
      Object.entries(files).map(([path, file]) => ({ path, ...toFile(file) }))
    ),
    texLive,
  });
  const read = (extension: string) => {
    const content = result.files.get(main.replace(/\.tex$/u, extension));
    return content && decoder.decode(content);
  };
  return {
    ...result,
    problems: readProblems({
      bibliographyLog: read(".blg"),
      log: read(".log"),
    }),
    project: { ...files, ...Object.fromEntries(result.files) },
    steps: result.runs
      .map(({ exitCode, program }) =>
        exitCode === 0 ? program : `${program}(${exitCode})`
      )
      .join(" "),
  };
};
