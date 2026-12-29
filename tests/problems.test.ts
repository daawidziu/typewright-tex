import { describe, expect, it } from "vitest";

import type { Problem } from "../src/index";
import { readProblems } from "../src/index";
import { compileDocument, hasStore } from "./compile-document";

/** `error main.tex:3 Undefined control sequence.` */
const summarize = (problems: Problem[]): string[] =>
  problems.map(
    ({ file = "?", level, line = "?", message }) =>
      `${level} ${file}:${line} ${message}`
  );

// These pieces are from real logs.
describe("the log of pdfTeX", () => {
  it("has errors with their place and more lines", () => {
    const log = String.raw`(./main.tex (./chapters/one (draft).tex
./chapters/one (draft).tex:12: Undefined control sequence.
l.12 Some \typo
                (and an open bracket
The control sequence at the end of the top line
of your error message was never \def'ed.

)
LaTeX Warning: Reference ${"`a'"} on page 1 undefined on input line 3.

`;
    expect(readProblems({ log })).toEqual([
      {
        details: String.raw`l.12 Some \typo
                (and an open bracket
The control sequence at the end of the top line
of your error message was never \def'ed.`,
        file: "chapters/one (draft).tex",
        level: "error",
        line: 12,
        message: "Undefined control sequence.",
        source: "log",
      },
      {
        details: "",
        file: "main.tex",
        level: "warning",
        line: 3,
        message:
          "LaTeX Warning: Reference `a' on page 1 undefined on input line 3.",
        source: "log",
      },
    ]);
  });

  it("has messages of several lines", () => {
    const log = `(./main.tex
Package hyperref Warning: Token not allowed in a PDF string (Unicode):
(hyperref)                removing \`math shift' on input line 8.

./main.tex:21: LaTeX Error: Unicode character ☃ (U+2603)
               not set up for use with LaTeX.

See the LaTeX manual or LaTeX Companion for explanation.
 ...                                              
                                                  
l.21 ☃

`;
    const problems = readProblems({ log });
    expect(summarize(problems)).toEqual([
      "warning main.tex:8 Package hyperref Warning: Token not allowed in a PDF string (Unicode): removing `math shift' on input line 8.",
      "error main.tex:21 LaTeX Error: Unicode character ☃ (U+2603) not set up for use with LaTeX.",
    ]);
    expect(problems[1]?.details).toMatch(
      /^\nSee the LaTeX manual[^]*l\.21 ☃$/u
    );
  });

  it("follows the open files after a warning with a place", () => {
    const log = `(./main.tex (./one.tex
pdfTeX warning (ext4): destination with the same identifier (name{page.1}) has been already used, duplicate ignored
<to be read again> 
                   \\relax 
l.36 
      [1]) (./two.tex
Overfull \\hbox (5.4pt too wide) in paragraph at lines 48--52
[]\\OT1/cmr/m/n/10 An open ( in the text
 []

) [2]
Missing character: There is no ż in font cmr10!
)`;
    expect(summarize(readProblems({ log }))).toEqual([
      "warning one.tex:36 pdfTeX warning (ext4): destination with the same identifier (name{page.1}) has been already used, duplicate ignored",
      String.raw`layout two.tex:48 Overfull \hbox (5.4pt too wide) in paragraph at lines 48--52`,
      "warning main.tex:? Missing character: There is no ż in font cmr10!",
    ]);
  });

  it("repeats nothing", () => {
    const warning =
      "LaTeX Warning: Citation `a' undefined on input line 3.\n\n";
    const log = `(./main.tex\n${warning}${warning}(./two.tex\n${warning}))`;
    expect(readProblems({ log }).map(({ file }) => file)).toEqual([
      "main.tex",
      "two.tex",
    ]);
  });

  it("can be missing", () => {
    expect(readProblems({})).toEqual([]);
  });
});

describe("the log of BibTeX", () => {
  it("has errors and warnings", () => {
    const bibliographyLog = `This is BibTeX, Version 0.99e (TeX Live 2026)
I couldn't open database file gone.bib
---line 9 of file main.aux
 : \\bibdata{refs,gone
 :                   }
I'm skipping whatever remains of this command
Database file #1: refs.bib
Warning--string name "month" is undefined
--line 2 of file refs.bib
I was expecting a \`,' or a \`}'---line 4 of file refs.bib
 : @article{c, title = {T} 
 :                         year = 1999}
I'm skipping whatever remains of this entry
A bad cross reference---entry "child"
refers to entry "parent", which doesn't exist
Too many commas in name 1 of "A, B, C, D" for entry a
while executing---line 1049 of file plain.bst
Warning--empty year in b
You've used 5 entries,
- -- 0
(There were 4 error messages)
`;
    const problems = readProblems({ bibliographyLog });
    expect(summarize(problems)).toEqual([
      "error main.aux:9 I couldn't open database file gone.bib",
      'warning refs.bib:2 Warning--string name "month" is undefined',
      "error refs.bib:4 I was expecting a `,' or a `}'",
      'error ?:? A bad cross reference---entry "child" refers to entry "parent", which doesn\'t exist',
      'error plain.bst:1049 Too many commas in name 1 of "A, B, C, D" for entry a',
      "warning ?:? Warning--empty year in b",
    ]);
    expect(problems[2]?.details).toBe(` : @article{c, title = {T} 
 :                         year = 1999}
I'm skipping whatever remains of this entry`);
  });
});

describe.skipIf(!hasStore)("a document with a mistake", () => {
  const cases: [mistake: string, problem: string][] = [
    ["\\typo", "error main.tex:3 Undefined control sequence."],
    ["$x_1_2$", "error main.tex:3 Double subscript."],
    ["\\textbf{x$}", "error main.tex:3 Extra }, or forgotten $."],
    [
      "\\includegraphics{a}",
      "error main.tex:3 LaTeX Error: File `a' not found.",
    ],
    [
      "\\begin{center}\\end{quote}",
      String.raw`error main.tex:3 LaTeX Error: \begin{center} on input line 3 ended by \end{quote}.`,
    ],
    [
      "\\section{A",
      String.raw`error ?:? File ended while scanning use of \@xdblarg.`,
    ],
    [
      "\\ref{a}",
      "warning main.tex:3 LaTeX Warning: Reference `a' on page 1 undefined on input line 3.",
    ],
    [
      "a\\label{a}\\label{a}",
      "warning main.aux:? LaTeX Warning: Label `a' multiply defined.",
    ],
    [
      "\\hbox to 1pt{wide}",
      String.raw`layout main.tex:3 Overfull \hbox (19.00003pt too wide) detected at line 3`,
    ],
    [
      "\\vbox to 1cm{a}",
      String.raw`layout main.tex:3 Underfull \vbox (badness 10000) detected at line 3`,
    ],
  ];

  it.each(cases)("%s", async (mistake, problem) => {
    const { problems } = await compileDocument({
      "main.tex": `\\documentclass{article}\\usepackage{graphicx}
\\begin{document}
${mistake}
\\end{document}
`,
    });
    expect(summarize(problems)).toContain(problem);
  });
});
