/**
 * Files from another source, such as a disk, a project, or a download. A file
 * loads only when a program opens it.
 */
export interface Folder {
  kind: "folder";
  /** The file or folder with this name. */
  get: (name: string) => File | Folder | undefined;
  /** The names of everything in the folder. */
  names: () => Iterable<string>;
}

export interface File {
  kind: "file";
  size: number;
  load: () => Uint8Array | Promise<Uint8Array>;
}

/** A file in a list, with a path such as `chapters/one.tex`. */
export interface ProjectFile {
  path: string;
  size: number;
  /** Called once per compile, and only if a program opens the file. */
  load: () => Uint8Array | Promise<Uint8Array>;
}

/** Makes a folder from a list of files. */
export const createFolder = (files: Iterable<ProjectFile>): Folder => {
  const entries = new Map<string, File | Folder>();
  const nested = new Map<string, ProjectFile[]>();
  for (const { load, path, size } of files) {
    const slash = path.indexOf("/");
    if (slash === -1) {
      entries.set(path, { kind: "file", load, size });
      continue;
    }
    const name = path.slice(0, slash);
    const inside = nested.get(name) ?? [];
    inside.push({ load, path: path.slice(slash + 1), size });
    nested.set(name, inside);
  }
  for (const [name, inside] of nested) {
    entries.set(name, createFolder(inside));
  }
  return {
    get: (name) => entries.get(name),
    kind: "folder",
    names: () => entries.keys(),
  };
};
