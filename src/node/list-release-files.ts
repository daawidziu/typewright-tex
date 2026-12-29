import { download } from "../store/download";
import type { Release } from "../store/release";
import { storePaths } from "../store/release";
import type { StoreIndex } from "../store/store-index";

export interface StoredFile {
  /** The path in the store. */
  path: string;
  /** The size without compression. */
  size: number;
  /** Downloads the file, and checks its checksum. */
  load: () => Promise<Uint8Array>;
}

/**
 * Lists the files of a release, without compression. In a folder with these
 * paths, `openUnpackedStore` can open the release. This downloads only the index
 * and the programs.
 */
export const listReleaseFiles = async (
  address: string,
  { engines, index }: Release
): Promise<StoredFile[]> => {
  const loadWhole = async (
    path: string,
    checksum: string
  ): Promise<StoredFile> => {
    const content = await download(`${address}/${path}`, checksum);
    return {
      load: async () => await Promise.resolve(content),
      path,
      size: content.length,
    };
  };
  const [indexFile, ...programs] = await Promise.all([
    loadWhole(storePaths.index(index), index),
    loadWhole(storePaths.engine("bibtex", engines.bibtex), engines.bibtex),
    loadWhole(storePaths.engine("pdftex", engines.pdftex), engines.pdftex),
  ]);
  // oxlint-disable-next-line no-unsafe-assignment -- The checksum proves that this is an index of ours.
  const { parts }: StoreIndex = JSON.parse(
    new TextDecoder().decode(await indexFile.load())
  );
  // Two parts of a TeX package can have the same content, and then the same
  // path.
  const files = new Map(
    parts.map(({ checksum, folders, package: name }): [string, StoredFile] => {
      const path = storePaths.package(name, checksum);
      return [
        path,
        {
          load: async () => await download(`${address}/${path}`, checksum),
          path,
          size: folders
            .flatMap(({ sizes }) => sizes)
            .reduce((sum, size) => sum + size, 0),
        },
      ];
    })
  );
  return [indexFile, ...programs, ...files.values()];
};
