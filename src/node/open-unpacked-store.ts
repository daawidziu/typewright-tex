import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import path from "node:path";

import type { TexLive } from "../build/compile";
import type { Release } from "../store/release";
import { storePaths } from "../store/release";
import type { StoreIndex } from "../store/store-index";
import { openIndex } from "../store/store-index";

/**
 * Opens a release from a folder with the same paths as the store, but without
 * compression. To need little memory, this reads only the files that TeX opens,
 * and never a whole part.
 */
export const openUnpackedStore = (
  folder: string,
  { engines, index }: Release
): TexLive => {
  const loadProgram = (name: keyof typeof engines) =>
    new WebAssembly.Module(
      readFileSync(path.join(folder, storePaths.engine(name, engines[name])))
    );
  // oxlint-disable-next-line no-unsafe-assignment -- This is an index of ours.
  const content: StoreIndex = JSON.parse(
    readFileSync(path.join(folder, storePaths.index(index)), "utf-8")
  );
  return {
    bibtex: loadProgram("bibtex"),
    pdftex: loadProgram("pdftex"),
    ...openIndex(content, (part, start, end) => {
      const place = storePaths.package(part.package, part.checksum);
      const file = openSync(path.join(folder, place), "r");
      try {
        const bytes = new Uint8Array(end - start);
        let size = 0;
        while (size < bytes.length) {
          const count = readSync(
            file,
            bytes,
            size,
            bytes.length - size,
            start + size
          );
          if (count === 0) {
            throw new Error(`${place} is too short`);
          }
          size += count;
        }
        return bytes;
      } finally {
        closeSync(file);
      }
    }),
  };
};
