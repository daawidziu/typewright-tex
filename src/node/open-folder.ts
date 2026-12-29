import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import type { File, Folder } from "../engine/folder";

const openEntry = (entry: string): File | Folder | undefined => {
  const status = statSync(entry, { throwIfNoEntry: false });
  if (status === undefined) {
    return undefined;
  }
  return status.isDirectory()
    ? openFolder(entry)
    : { kind: "file", load: () => readFileSync(entry), size: status.size };
};

/** A folder on disk. A program reads its files and never changes them. */
export const openFolder = (folder: string): Folder => ({
  get: (name) => openEntry(path.join(folder, name)),
  kind: "folder",
  names: () => readdirSync(folder),
});
