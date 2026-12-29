import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { compileDocument, hasStore } from "./compile-document";
import { document, ENDLESS_LOOPS, PAPER, REFERENCES } from "./documents";

describe.skipIf(!hasStore)("a document with an error", () => {
  it("runs once and still gives a PDF", async () => {
    const { files, steps } = await compileDocument({
      "main.tex": document("\\typo\\section{One}\\label{a}\\ref{a}"),
    });
    expect(steps).toBe("pdflatex(1)");
    expect(files.has("main.pdf")).toBe(true);
  });

  it("leaves no half file behind when pdfTeX stops in the middle", async () => {
    const image = new URL("fixtures/broken-png/broken.png", import.meta.url);
    const { files } = await compileDocument({
      "broken.png": readFileSync(image),
      "main.tex": document(
        "One\\newpage\\includegraphics{broken.png}",
        "\\usepackage{graphicx}"
      ),
    });
    expect([...files.keys()].toSorted()).toEqual(["main.aux", "main.log"]);
  });

  it("still gets its reference list", async () => {
    const { files, problems, steps } = await compileDocument({
      ...PAPER,
      "main.tex": PAPER["main.tex"].replace("See", "\\typo"),
    });
    expect(steps).toBe("pdflatex(1) bibtex pdflatex(1)");
    expect(problems.filter(({ level }) => level === "error")).toHaveLength(1);
    expect(files.has("main.bbl")).toBe(true);
  });

  it("recovers when a mistake in the .bib file is fixed", async () => {
    const broken = await compileDocument({
      ...PAPER,
      "references.bib": REFERENCES.replace("Literate", "Literate_x"),
    });
    expect(broken.problems).toContainEqual(
      expect.objectContaining({ file: "main.bbl", level: "error" })
    );
    const fixed = await compileDocument({ ...broken.project, ...PAPER });
    expect(fixed.steps).toBe("bibtex pdflatex");
    expect(fixed.problems).toEqual([]);
  });

  it("goes on after an error in BibTeX", async () => {
    const { problems, steps } = await compileDocument({
      ...PAPER,
      "references.bib": `${REFERENCES}@article{broken`,
    });
    expect(steps).toBe("pdflatex bibtex(2) pdflatex pdflatex");
    expect(problems).toMatchObject([
      { file: "references.bib", level: "error", source: "bibliographyLog" },
    ]);
  });

  it("says that a .bib file is missing", async () => {
    const { problems } = await compileDocument({
      "main.tex": PAPER["main.tex"],
    });
    expect(problems.map(({ message }) => message)).toContain(
      "I couldn't open database file references.bib"
    );
  });

  // WebAssembly has a smaller call stack, and TeX has to stop before it is
  // full.
  it.each(ENDLESS_LOOPS)("ends the endless loop %s", async (body, limit) => {
    const { problems } = await compileDocument({ "main.tex": document(body) });
    expect(problems[0]?.message).toBe(
      `TeX capacity exceeded, sorry [${limit}].`
    );
  });
});
