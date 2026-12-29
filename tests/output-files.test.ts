import { describe, expect, it } from "vitest";

import { isOutputFile } from "../src/index";

describe("the files that a compile writes", () => {
  it.each([
    "main.aux",
    "chapters/one.aux",
    "main.synctex.gz",
    "main.run.xml",
    "My thesis v1.2.log",
    "MAIN.TOC",
  ])("knows %s", (path) => {
    expect(isOutputFile(path)).toBe(true);
  });

  it.each([
    "main.tex",
    "main.pdf",
    "data.gz",
    "feed.xml",
    "aux",
    "log/notes.txt",
    ".aux/notes.txt",
  ])("leaves out %s", (path) => {
    expect(isOutputFile(path)).toBe(false);
  });
});
