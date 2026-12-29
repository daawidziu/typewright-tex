export const REFERENCES = `
@article{knuth, author={Donald Knuth}, title={Literate}, journal={CJ}, year=1984}
@article{lamport, author={Leslie Lamport}, title={Clocks}, journal={CACM}, year=1978}
`;

export const document = (body: string, preamble = ""): string =>
  `\\documentclass{article}${preamble}
\\begin{document}
${body}
\\end{document}
`;

export const bibliography =
  "\\bibliographystyle{plain}\\bibliography{references}";

/**
 * A table of contents, a label, and a citation. Each one needs a helper file.
 */
export const PAPER = {
  "main.tex": document(
    `\\tableofcontents\\section{One}\\label{one}See \\ref{one}, \\cite{knuth}.${bibliography}`
  ),
  "references.bib": REFERENCES,
};

/** Macros that call themselves, and the limit of TeX that each one reaches. */
export const ENDLESS_LOOPS = [
  [String.raw`\def\a{\number\a}\a`, "expansion depth=1000"],
  [
    String.raw`\def\a{\expandafter\number\expandafter\a}\edef\b{\a}`,
    "expansion depth=1000",
  ],
  [String.raw`\def\a{\expandafter\a\a}\a`, "input stack size=10000"],
  [String.raw`\def\a{\hbox\bgroup\a}\a`, "grouping levels=255"],
  [String.raw`$\def\a{\left(\a}\a$`, "grouping levels=255"],
];
