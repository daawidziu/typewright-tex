/**
 * Compiles a document as `latexmk` does. It runs pdfTeX and BibTeX until
 * nothing changes anymore.
 */
import type { FileNode } from "../engine/file-system";
import { contentOf, FileSystem, resolvePath } from "../engine/file-system";
import type { Folder } from "../engine/folder";
import type { ProgramResult } from "../engine/run-program";
import { runProgram } from "../engine/run-program";
import { canMakeBibliography, seenByBibtex } from "./bibliography";

/** Where TeX Live and the project are, as the programs see them. */
const TEX_LIVE = "/usr/local/texlive/2026";
const PROGRAMS = `${TEX_LIVE}/bin/x86_64-linux`;
const PROJECT = "/project";

/** The limit of latexmk. Some documents change in every run. */
const MOST_PDFLATEX_RUNS = 5;

/**
 * What LaTeX writes to the .aux file for one page without references. As with
 * latexmk, a new document starts with this file, so that it needs only one run
 * if it has no references.
 */
const SIMPLEST_AUX = "\\relax \n\\gdef \\@abspage@last{1}\n";

export interface TexLive {
  pdftex: WebAssembly.Module;
  bibtex: WebAssembly.Module;
  files: Folder;
  /** The TeX package that has the file at this path. */
  packageOf: (path: string) => string | undefined;
}

export interface CompileOptions {
  texLive: TexLive;
  /** The files of the project, with the helper files of the last compile. */
  project: Folder;
  /** The path of the main file, such as `main.tex`. */
  main: string;
  /** The date that `\today` prints, in UTC. */
  date?: Date;
}

export interface Run {
  program: "bibtex" | "pdflatex";
  exitCode: number;
  milliseconds: number;
}

export interface CompileResult {
  /**
   * Everything that the programs wrote, by its path in the project: the PDF,
   * the logs, and the helper files. Helper files that are the same as before
   * are left out.
   */
  files: Map<string, Uint8Array>;
  runs: Run[];
  /** The TeX packages whose files the programs read. */
  packages: string[];
}

/** After a fatal error, pdfTeX leaves half a SyncTeX file with this name. */
const UNFINISHED = ".synctex(busy)";

const encoder = new TextEncoder();

const isSame = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length &&
  // If a program writes into a file that another one has read, it gets a copy.
  // So two contents at the same place in memory are the same.
  ((one.buffer === other.buffer && one.byteOffset === other.byteOffset) ||
    one.every((byte, index) => byte === other[index]));

/** Takes the content out of a file, without the unused space after it. */
const takeContent = (file: FileNode): Uint8Array => {
  const content = contentOf(file);
  const { buffer, byteOffset } = content;
  if (file.isShared || byteOffset !== 0 || !(buffer instanceof ArrayBuffer)) {
    return content.slice();
  }
  // A PDF can have 40 MB, and this frees the old buffer at once.
  return new Uint8Array(buffer.transfer(content.length));
};

const createFileSystem = (texLive: TexLive, project: Folder): FileSystem => {
  const fileSystem = new FileSystem();
  fileSystem.mount(TEX_LIVE, texLive.files);
  fileSystem.mount(PROJECT, project);
  // The programs find TeX Live by looking for their own name in PATH.
  fileSystem.add(`${PROGRAMS}/pdflatex`, new Uint8Array());
  fileSystem.add(`${PROGRAMS}/bibtex`, new Uint8Array());
  return fileSystem;
};

/**
 * The project's files that a run read and that have changed since, or are new.
 */
const findChanges = (
  fileSystem: FileSystem,
  { missing, read }: ProgramResult
): string[] =>
  [...read.keys(), ...missing].filter((path) => {
    const file = fileSystem.find(path);
    const before = read.get(path);
    return (
      path.startsWith(`${PROJECT}/`) &&
      file?.kind === "file" &&
      (before === undefined || !isSame(before, contentOf(file)))
    );
  });

/**
 * Compiles a document. It throws if the main file doesn't exist, or if a
 * program can't do its work at all.
 */
export const compile = async ({
  texLive,
  project,
  main,
  date = new Date(),
}: CompileOptions): Promise<CompileResult> => {
  const fileSystem = createFileSystem(texLive, project);
  const mainPath = resolvePath(PROJECT, main);
  if (fileSystem.find(mainPath)?.kind !== "file") {
    throw new Error(`${main} doesn't exist`);
  }
  const folder = resolvePath(mainPath, "..");
  const mainName = mainPath.slice(folder.length + 1);
  const job = mainName.replace(/\.[^.]*$/u, "");
  if (fileSystem.find(`${folder}/${job}.aux`) === undefined) {
    fileSystem.add(`${folder}/${job}.aux`, encoder.encode(SIMPLEST_AUX));
  }

  const runs: Run[] = [];
  const packages = new Set<string>();
  const run = async (
    program: Run["program"],
    ...args: string[]
  ): Promise<ProgramResult> => {
    const started = performance.now();
    const result = await runProgram({
      args: [program, ...args],
      date,
      environment: {
        PATH: PROGRAMS,
        PWD: folder,
        // The limit for macros that call each other. TeX Live allows 10000, but
        // in Chrome the call stack is full after about 2500. An endless loop
        // has to reach this limit first, or TeX can't report where the loop is.
        expand_depth: "1000",
        // Without this, pdfTeX breaks the lines of its log after 79 characters.
        max_print_line: "10000",
      },
      fileSystem,
      module: program === "bibtex" ? texLive.bibtex : texLive.pdftex,
    });
    const milliseconds = performance.now() - started;
    runs.push({ exitCode: result.exitCode, milliseconds, program });
    for (const path of result.read.keys()) {
      const name = path.startsWith(`${TEX_LIVE}/`)
        ? texLive.packageOf(path.slice(TEX_LIVE.length + 1))
        : undefined;
      if (name !== undefined) {
        packages.add(name);
      }
    }
    return result;
  };

  const bibtexRuns = new Map<string, ProgramResult>();
  const needsBibtex = async (list: string): Promise<boolean> => {
    const options = { fileSystem, folder, list, texLive: TEX_LIVE };
    if (!(await canMakeBibliography(options))) {
      return false;
    }
    const last = bibtexRuns.get(list);
    return (
      last === undefined ||
      findChanges(fileSystem, last).some((path) => {
        const file = fileSystem.find(path);
        const before = last.read.get(path);
        return (
          before === undefined ||
          file?.kind !== "file" ||
          seenByBibtex(path, before) !== seenByBibtex(path, contentOf(file))
        );
      })
    );
  };

  /**
   * After an error, another run helps only if an old file may have caused the
   * error and has changed since. That can be a reference list, or a helper file
   * of an earlier compile.
   */
  const needsPdflatex = (last: ProgramResult): boolean =>
    findChanges(fileSystem, last).some((path) => {
      const file = fileSystem.find(path);
      const original = file?.kind === "file" ? file.original : undefined;
      const before = last.read.get(path);
      return (
        last.exitCode === 0 ||
        path.endsWith(".bbl") ||
        (original !== undefined &&
          before !== undefined &&
          isSame(original, before))
      );
    });

  // If the project has the .aux file of the last compile, BibTeX can run first.
  // A change in a .bib file then needs only one run of pdfTeX.
  let lists = [`${job}.bbl`];
  let last: ProgramResult | undefined;
  for (let count = 0; count < MOST_PDFLATEX_RUNS; count += 1) {
    for (const list of lists) {
      if (await needsBibtex(list)) {
        bibtexRuns.set(list, await run("bibtex", list.replace(/\.bbl$/u, "")));
      }
    }
    if (last !== undefined && !needsPdflatex(last)) {
      break;
    }
    last = await run(
      "pdflatex",
      "-interaction=nonstopmode",
      "-file-line-error",
      // Writes main.synctex.gz, which connects places in the PDF and the source.
      "-synctex=1",
      mainName
    );
    if (!fileSystem.written.has(`${folder}/${job}.log`)) {
      throw new Error(`pdfTeX didn't start:\n${last.output}`);
    }
    lists = [...last.read.keys(), ...last.missing]
      .filter((path) => path.startsWith(`${folder}/`) && path.endsWith(".bbl"))
      .map((path) => path.slice(folder.length + 1));
  }

  const files = new Map<string, Uint8Array>();
  for (const path of fileSystem.written) {
    const file = fileSystem.find(path);
    if (
      path.startsWith(`${PROJECT}/`) &&
      !path.endsWith(UNFINISHED) &&
      file?.kind === "file"
    ) {
      const content = contentOf(file);
      if (file.original === undefined || !isSame(file.original, content)) {
        files.set(path.slice(PROJECT.length + 1), takeContent(file));
      }
    }
  }
  return { files, packages: [...packages].toSorted(), runs };
};
