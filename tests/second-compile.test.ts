import { describe, expect, it } from "vitest";

import { compileDocument, hasStore } from "./compile-document";
import { PAPER, REFERENCES } from "./documents";

describe.skipIf(!hasStore)("a second compile", () => {
  it("needs one run and leaves out the files that are the same", async () => {
    const first = await compileDocument(PAPER);
    const { files, steps } = await compileDocument(first.project);
    expect(steps).toBe("bibtex pdflatex");
    expect([...files.keys()].toSorted()).toEqual([
      "main.blg",
      "main.log",
      "main.pdf",
      "main.synctex.gz",
    ]);
  });

  it("gives the same PDF as a fresh one after a change", async () => {
    const first = await compileDocument(PAPER);
    const changed = {
      "main.tex": PAPER["main.tex"].replace(
        "See",
        "\\newpage\\section{Two}\\cite{lamport}"
      ),
    };
    const fresh = await compileDocument({ ...PAPER, ...changed });
    const second = await compileDocument({ ...first.project, ...changed });
    expect(second.files.get("main.pdf")).toEqual(fresh.files.get("main.pdf"));
    expect(second.problems).toEqual([]);
  });

  it("needs one run of pdfTeX after a change in a .bib file", async () => {
    const first = await compileDocument(PAPER);
    const { files, steps } = await compileDocument({
      ...first.project,
      "references.bib": REFERENCES.replace("Literate", "Programming"),
    });
    expect(steps).toBe("bibtex pdflatex");
    expect(new TextDecoder().decode(files.get("main.bbl"))).toContain(
      "Programming"
    );
  });

  it.each(["main.aux", "main.toc", "main.bbl"])(
    "recovers from a damaged %s",
    async (name) => {
      const first = await compileDocument(PAPER);
      const { [name]: file } = first.project;
      const damaged = file instanceof Uint8Array ? file.slice(0, 30) : "";
      const { files, problems } = await compileDocument({
        ...first.project,
        [name]: damaged,
      });
      expect(problems).toEqual([]);
      expect(files.get("main.pdf")).toEqual(first.files.get("main.pdf"));
      expect(files.get(name)).toEqual(file);
    }
  );
});
