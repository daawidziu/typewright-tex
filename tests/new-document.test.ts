import { describe, expect, it } from "vitest";

import { compileDocument, hasStore } from "./compile-document";
import { bibliography, document, PAPER, REFERENCES } from "./documents";

describe.skipIf(!hasStore)("a new document", () => {
  it("needs one run without references", async () => {
    const { files, problems, steps } = await compileDocument({
      "main.tex": document("Hello"),
    });
    expect(steps).toBe("pdflatex");
    expect([...files.keys()].toSorted()).toEqual([
      "main.aux",
      "main.log",
      "main.pdf",
      "main.synctex.gz",
    ]);
    expect(problems).toEqual([]);
  });

  it("runs until every reference is right", async () => {
    const { problems, steps } = await compileDocument(PAPER);
    expect(steps).toBe("pdflatex bibtex pdflatex pdflatex");
    expect(problems).toEqual([]);
  });

  it("stops after five runs if it never comes to rest", async () => {
    const counter = String.raw`\newcount\n \newwrite\file
      \openin1=n.txt \ifeof1 \else \read1 to\x \n=\x \fi \closein1
      \advance\n by 1 \immediate\openout\file=n.txt
      \immediate\write\file{\the\n}\immediate\closeout\file`;
    const { steps } = await compileDocument({ "main.tex": document(counter) });
    expect(steps).toBe("pdflatex pdflatex pdflatex pdflatex pdflatex");
  });

  it("makes several reference lists", async () => {
    const { files, problems, steps } = await compileDocument({
      "main.tex": document(
        `\\cite{knuth}\\citeweb{lamport}${bibliography}
        \\bibliographystyleweb{plain}\\bibliographyweb{references}`,
        "\\usepackage{multibib}\\newcites{web}{Web}"
      ),
      "references.bib": REFERENCES,
    });
    expect(steps).toBe("pdflatex bibtex bibtex pdflatex pdflatex");
    expect(files.has("main.bbl") && files.has("web.bbl")).toBe(true);
    expect(problems).toEqual([]);
  });

  it("finds the citations in included chapters", async () => {
    const { files, problems } = await compileDocument({
      "chapters/one.tex": "\\section{One}\\cite{knuth}",
      "main.tex": document(`\\include{chapters/one}${bibliography}`),
      "references.bib": REFERENCES,
    });
    expect(files.has("chapters/one.aux")).toBe(true);
    expect(problems).toEqual([]);
  });

  it("has an empty list without citations, and only a warning", async () => {
    const uncited = {
      "main.tex": document(`Hello${bibliography}`),
      "references.bib": REFERENCES,
    };
    const { files, problems, steps } = await compileDocument(uncited);
    expect(steps).toBe("pdflatex bibtex(2) pdflatex");
    expect(problems.map(({ level }) => level)).toEqual(["warning", "warning"]);
    expect(problems.at(-1)?.message).toBe(
      String.raw`I found no \citation commands`
    );

    // The PDF is the same if the document had a citation before.
    const cited = await compileDocument(PAPER);
    const second = await compileDocument({ ...cited.project, ...uncited });
    expect(second.problems.map(({ level }) => level)).not.toContain("error");
    expect(second.files.get("main.pdf")).toEqual(files.get("main.pdf"));
  });

  it("keeps a reference list that has no .bib file", async () => {
    const list = `\\begin{thebibliography}{1}
      \\bibitem{knuth} From arXiv.\\end{thebibliography}`;
    const { files, problems, steps } = await compileDocument({
      "main.bbl": list,
      "main.tex": PAPER["main.tex"],
    });
    expect(steps).toBe("pdflatex pdflatex");
    expect(files.has("main.bbl")).toBe(false);
    expect(problems).toEqual([]);
  });
});
