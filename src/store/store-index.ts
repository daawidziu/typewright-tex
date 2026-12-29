/**
 * The index of the store: every file of TeX Live, and which part has it. TeX
 * looks for many files that don't exist, and the index answers that without a
 * download.
 */
import type { File, Folder } from "../engine/folder";

/**
 * One download: a TeX package, or some files of a large one. Its content is all
 * its files, one directly after another, in the order of this list.
 */
export interface Part {
  package: string;
  checksum: string;
  folders: { path: string; names: string[]; sizes: number[] }[];
}

export interface StoreIndex {
  parts: Part[];
}

/**
 * The package with the files that TeX Live's own installer makes: the settings,
 * the list of all fonts, and the format. Every compile needs all of them.
 */
export const INSTALLATION = "installation";

/** Files of one folder that are in the same part. */
interface FileGroup {
  part: Part;
  names: string[];
  sizes: number[];
  /** Where the first file starts in the part. */
  offset: number;
}

interface TexFolder {
  groups: FileGroup[];
  folders: Map<string, TexFolder>;
  /**
   * The list of all files in this tree. Only the top folder of a tree has one.
   */
  list?: File;
}

const LIST = "ls-R";
/**
 * TeX doesn't search these folders. It looks up files in their list, `ls-R`.
 */
const TREES = ["texmf-dist", "texmf-var"];

const byName = (one: string, other: string): number => (one < other ? -1 : 1);

/**
 * Lists all files as `mktexlsr` does. If two folders have a file with the same
 * name, TeX takes the first one in the list, so the order matters.
 */
const listFiles = (folder: TexFolder, path = "."): string =>
  [
    `${path}:`,
    ...folder.groups.flatMap(({ names }) => names).toSorted(byName),
    "",
    ...[...folder.folders]
      .toSorted(([one], [other]) => byName(one, other))
      .map(([name, inside]) => listFiles(inside, `${path}/${name}`)),
  ].join("\n");

const createFileList = (tree: TexFolder): File => {
  const content = new TextEncoder().encode(listFiles(tree));
  return { kind: "file", load: () => content, size: content.length };
};

/**
 * Gets a file from a part, by where it starts and ends there. Returns a promise
 * only if the part isn't loaded yet.
 */
export type LoadContent = (
  part: Part,
  start: number,
  end: number
) => Uint8Array | Promise<Uint8Array>;

const openTexFolder = (folder: TexFolder, loadContent: LoadContent): Folder => {
  // A document needs only a few of the 6700 folders, so this prepares the files
  // of a folder when TeX looks into it.
  let entries: Map<string, File | Folder> | undefined;
  const open = (): Map<string, File | Folder> => {
    const opened = new Map<string, File | Folder>();
    for (const [name, inside] of folder.folders) {
      opened.set(name, openTexFolder(inside, loadContent));
    }
    for (const { names, offset, part, sizes } of folder.groups) {
      let end = offset;
      for (const [index, name] of names.entries()) {
        const start = end;
        const size = sizes[index] ?? 0;
        end += size;
        opened.set(name, {
          kind: "file",
          load: (): ReturnType<LoadContent> =>
            loadContent(part, start, start + size),
          size,
        });
      }
    }
    if (folder.list !== undefined) {
      opened.set(LIST, folder.list);
    }
    return opened;
  };
  return {
    get: (name) => {
      entries ??= open();
      return entries.get(name);
    },
    kind: "folder",
    names: () => {
      entries ??= open();
      return entries.keys();
    },
  };
};

export interface TexFiles {
  files: Folder;
  /** The TeX package that has the file at this path. */
  packageOf: (path: string) => string | undefined;
}

/** Shows an index as a folder. A file loads when TeX opens it. */
export const openIndex = (
  index: StoreIndex,
  loadContent: LoadContent
): TexFiles => {
  const root: TexFolder = { folders: new Map(), groups: [] };
  const byPath = new Map([["", root]]);
  const makeFolder = (path: string): TexFolder => {
    const known = byPath.get(path);
    if (known !== undefined) {
      return known;
    }
    const slash = path.lastIndexOf("/");
    const folder: TexFolder = { folders: new Map(), groups: [] };
    makeFolder(path.slice(0, Math.max(slash, 0))).folders.set(
      path.slice(slash + 1),
      folder
    );
    byPath.set(path, folder);
    return folder;
  };

  for (const part of index.parts) {
    let offset = 0;
    for (const { names, path, sizes } of part.folders) {
      makeFolder(path).groups.push({ names, offset, part, sizes });
      offset += sizes.reduce((sum, size) => sum + size, 0);
    }
  }
  for (const path of TREES) {
    const tree = makeFolder(path);
    tree.list = createFileList(tree);
  }

  return {
    files: openTexFolder(root, loadContent),
    packageOf: (path) => {
      const slash = path.lastIndexOf("/");
      const name = path.slice(slash + 1);
      return byPath
        .get(path.slice(0, Math.max(slash, 0)))
        ?.groups.find(({ names }) => names.includes(name))?.part.package;
    },
  };
};
