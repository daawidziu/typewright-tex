import { setImmediate } from "node:timers/promises";

import { describe, expect, it } from "vitest";

import { compileDocument, hasStore } from "./compile-document";
import { document, REFERENCES } from "./documents";

describe.skipIf(!hasStore)("the files of a project", () => {
  it("can have any name", async () => {
    const { files, problems } = await compileDocument(
      {
        // Two of these are also names of folders at the root of the computer.
        "dev/one.tex": "One",
        "my thesis/figures (new)/three.tex": "Three",
        "my thesis/usr/two.tex": "Two",
        "my thesis/zażółć 1.2.tex": document(
          `\\input{../dev/one}\\input{usr/two}\\input{figures (new)/three}
          \\cite{knuth}\\bibliographystyle{plain}\\bibliography{../references}`
        ),
        "references.bib": REFERENCES,
      },
      "my thesis/zażółć 1.2.tex"
    );
    expect(problems).toEqual([]);
    expect(files.has("my thesis/zażółć 1.2.pdf")).toBe(true);
    expect(files.has("my thesis/zażółć 1.2.bbl")).toBe(true);
  });

  it("load only when the document uses them", async () => {
    const loaded: string[] = [];
    const chapter = (name: string) => ({
      load: async () => {
        loaded.push(name);
        return await setImmediate(new TextEncoder().encode(name));
      },
      size: name.length,
    });
    const { files } = await compileDocument({
      "main.tex": document("\\input{used}\\input{used}\\ref{x}\\label{x}"),
      "unused.tex": chapter("unused"),
      "used.tex": chapter("used"),
    });
    expect(loaded).toEqual(["used"]);
    expect(files.has("main.pdf")).toBe(true);
  });

  it("stop the compile if one can't load", async () => {
    const compiling = compileDocument({
      "main.tex": document("\\input{chapter}"),
      "chapter.tex": {
        load: async () => {
          await setImmediate();
          throw new Error("No connection");
        },
        size: 1,
      },
    });
    await expect(compiling).rejects.toThrow("No connection");
  });

  it("have to include the main file", async () => {
    await expect(compileDocument({})).rejects.toThrow("main.tex doesn't exist");
  });
});
