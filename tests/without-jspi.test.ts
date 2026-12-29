import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { brotliDecompressSync } from "node:zlib";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Folder } from "../src/engine/folder";
import { createFolder } from "../src/engine/folder";
import { newestRelease, releases, storePaths } from "../src/store/release";
import type { StoreIndex } from "../src/store/store-index";
import { openIndex } from "../src/store/store-index";
import { hasStore } from "./compile-document";
import { document } from "./documents";

const readStore = (path: string): Uint8Array<ArrayBuffer> =>
  brotliDecompressSync(
    readFileSync(new URL(`../.work/store/${path}`, import.meta.url))
  );

/** Opens the store on the disk, so that every file loads at once. */
const openStoreOnDisk = () => {
  const { engines, index } = releases[newestRelease];
  // oxlint-disable-next-line no-unsafe-assignment -- This is an index of ours.
  const content: StoreIndex = JSON.parse(
    new TextDecoder().decode(readStore(storePaths.index(index)))
  );
  const loadProgram = (name: keyof typeof engines) =>
    new WebAssembly.Module(readStore(storePaths.engine(name, engines[name])));
  return {
    bibtex: loadProgram("bibtex"),
    pdftex: loadProgram("pdftex"),
    ...openIndex(content, (part, start, end) =>
      readStore(storePaths.package(part.package, part.checksum)).subarray(
        start,
        end
      )
    ),
  };
};

const text = new TextEncoder().encode(document("Hello"));
const compileProject = async (project: Folder) => {
  const { compile } = await import("../src/build/compile");
  return await compile({
    main: "main.tex",
    project,
    texLive: openStoreOnDisk(),
  });
};

describe.skipIf(!hasStore)("a runtime without JSPI", () => {
  beforeEach(() => {
    const { Instance, Module } = WebAssembly;
    vi.stubGlobal("WebAssembly", { Instance, Module });
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("can compile if every file loads at once", async () => {
    const { files } = await compileProject(
      createFolder([{ load: () => text, path: "main.tex", size: text.length }])
    );
    expect(files.has("main.pdf")).toBe(true);
  });

  it("can't wait for a file", async () => {
    const compiling = compileProject(
      createFolder([
        {
          load: async () => await setImmediate(text),
          path: "main.tex",
          size: text.length,
        },
      ])
    );
    await expect(compiling).rejects.toThrow(
      "A program can only wait for a file with JSPI"
    );
  });
});
