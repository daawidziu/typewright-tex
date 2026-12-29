import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliDecompress } from "node:zlib";

import type { ReleaseName } from "../src/store/release";
import { releases, storePaths } from "../src/store/release";
import type { StoreIndex } from "../src/store/store-index";

/** The content type of a file in the store, by the first folder of its path. */
export const CONTENT_TYPES: Record<string, string> = {
  engines: "application/wasm",
  indexes: "application/json",
  packages: "application/octet-stream",
  releases: "application/json",
};

/**
 * The paths of all files that belong to a release. The store on this computer
 * can have more files, from builds that we never published. The release file
 * comes last, so that it goes online only after everything else.
 */
export const listFiles = async (
  store: string,
  name: ReleaseName
): Promise<string[]> => {
  const { engines, index } = releases[name];
  const indexFile = storePaths.index(index);
  const content = await promisify(brotliDecompress)(
    await readFile(path.join(store, indexFile))
  );
  // oxlint-disable-next-line no-unsafe-assignment -- This is an index of ours.
  const { parts }: StoreIndex = JSON.parse(content.toString());
  return [
    ...new Set([
      ...parts.map((part) => storePaths.package(part.package, part.checksum)),
      storePaths.engine("bibtex", engines.bibtex),
      storePaths.engine("pdftex", engines.pdftex),
      indexFile,
      storePaths.release(name),
    ]),
  ];
};
