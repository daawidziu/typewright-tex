import path from "node:path";

import type { Part } from "../src/store/store-index";
import type { TexFile } from "./tex-files";

/**
 * How many bytes a part can have. With smaller parts pdfTeX waits more often,
 * because it asks for its files one after another. Larger parts have more files
 * that a document doesn't need. A file that is larger than this gets a part of
 * its own.
 */
const LARGEST_PART = 500_000;

export interface NewPart {
  /** The files of one folder are next to each other, as in the index. */
  files: TexFile[];
  package: string;
}

const folderOf = (file: TexFile): string => path.posix.dirname(file.path);

/** Splits the files of each TeX package into parts. */
export const createParts = (
  files: TexFile[],
  largest = LARGEST_PART
): NewPart[] => {
  const parts: NewPart[] = [];
  for (const [name, unsorted] of Map.groupBy(files, (file) => file.package)) {
    const inside = [...Map.groupBy(unsorted, folderOf).values()].flat();
    let size = Number.POSITIVE_INFINITY;
    let part: TexFile[] = [];
    for (const file of inside) {
      if (size + file.size > largest) {
        part = [];
        size = 0;
        parts.push({ files: part, package: name });
      }
      part.push(file);
      size += file.size;
    }
  }
  return parts;
};

/** What the index says about a part. */
export const describePart = (part: NewPart, checksum: string): Part => ({
  checksum,
  folders: [...Map.groupBy(part.files, folderOf)].map(([folder, files]) => ({
    names: files.map((file) => path.posix.basename(file.path)),
    path: folder === "." ? "" : folder,
    sizes: files.map((file) => file.size),
  })),
  package: part.package,
});
