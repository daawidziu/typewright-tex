/**
 * The endings of the files that LaTeX, BibTeX, and common TeX packages write
 * next to a document. PDFs aren't in this list, because a figure can be a PDF
 * too.
 */
const ENDINGS = new Set([
  // Logs and SyncTeX.
  "blg",
  "log",
  "synctex.gz",
  // LaTeX and hyperref.
  "aux",
  "bbl",
  "lof",
  "lot",
  "out",
  "toc",
  // beamer
  "nav",
  "snm",
  "vrb",
  // biblatex
  "bcf",
  "run.xml",
  // Indexes and glossaries.
  "acn",
  "acr",
  "alg",
  "glg",
  "glo",
  "gls",
  "idx",
  "ilg",
  "ind",
  "ist",
  // Lists of algorithms, listings, theorems, and to-dos.
  "loa",
  "loe",
  "lol",
  "tdo",
  "thm",
  // minitoc, elsarticle, longtable, and others.
  "auxlock",
  "maf",
  "mtc",
  "spl",
  "upa",
  "upb",
]);

/**
 * Whether a compile writes files with this name, such as `main.aux`. Nobody
 * edits them, and each compile replaces them.
 */
export const isOutputFile = (path: string): boolean => {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const [, ...endings] = name.split(".");
  return (
    ENDINGS.has(endings.slice(-1).join(".")) ||
    ENDINGS.has(endings.slice(-2).join("."))
  );
};
