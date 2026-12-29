/**
 * The files that a TeX program sees, all in memory: TeX Live, the project, and
 * what the programs write. One compile uses one file system, so each program
 * finds what the programs before it wrote.
 */
import type { Folder } from "./folder";

export interface FileNode {
  kind: "file";
  inode: number;
  size: number;
  /**
   * This can be longer than the file. It is undefined until something loads the
   * file.
   */
  buffer: Uint8Array | undefined;
  load: (() => Uint8Array | Promise<Uint8Array>) | undefined;
  /**
   * Whether something else uses this buffer too. A write then has to copy it
   * first.
   */
  isShared: boolean;
  /** What was in the file before this compile, if a program read it. */
  original: Uint8Array | undefined;
}

export interface FolderNode {
  kind: "folder";
  inode: number;
  entries: Map<string, FileNode | FolderNode>;
  source: Folder | undefined;
  /** The names that a program has removed, although `source` still has them. */
  removed: Set<string>;
}

const SMALLEST_BUFFER = 4096;

/** Joins an absolute path with a relative one, and resolves `.` and `..`. */
export const resolvePath = (folder: string, path: string): string => {
  const names: string[] = [];
  for (const name of `${folder}/${path}`.split("/")) {
    if (name === "..") {
      names.pop();
    } else if (name !== "" && name !== ".") {
      names.push(name);
    }
  }
  return `/${names.join("/")}`;
};

const splitPath = (path: string): { folder: string; name: string } => {
  const slash = path.lastIndexOf("/");
  return { folder: path.slice(0, slash), name: path.slice(slash + 1) };
};

/** The names in a folder, sorted, so that every computer gives the same order. */
export const listFolder = (folder: FolderNode): string[] => {
  const names = new Set(folder.source?.names()).difference(folder.removed);
  return [...names.union(new Set(folder.entries.keys()))].toSorted();
};

/** The content of a file that is already loaded. */
export const contentOf = (file: FileNode): Uint8Array =>
  file.buffer?.subarray(0, file.size) ?? new Uint8Array();

/** The content of a file, or a promise if the file isn't loaded yet. */
export const loadFile = (file: FileNode): Uint8Array | Promise<Uint8Array> => {
  if (file.buffer !== undefined || file.load === undefined) {
    return contentOf(file);
  }
  const keep = (buffer: Uint8Array): Uint8Array => {
    file.buffer = buffer;
    file.isShared = true;
    file.original = buffer;
    file.size = buffer.length;
    return buffer;
  };
  const loaded = file.load();
  return loaded instanceof Uint8Array ? keep(loaded) : loaded.then(keep);
};

/** Every path here is absolute and comes from {@link resolvePath}. */
export class FileSystem {
  #inodes = 0;
  readonly #root = this.#newFolder();
  readonly #written = new Set<string>();

  #newFolder(source?: Folder): FolderNode {
    this.#inodes += 1;
    return {
      entries: new Map(),
      inode: this.#inodes,
      kind: "folder",
      removed: new Set(),
      source,
    };
  }

  #newFile(
    file: Partial<Pick<FileNode, "buffer" | "isShared" | "load" | "size">>
  ): FileNode {
    this.#inodes += 1;
    return {
      buffer: undefined,
      inode: this.#inodes,
      isShared: false,
      kind: "file",
      load: undefined,
      original: undefined,
      size: 0,
      ...file,
    };
  }

  /** Shows a folder from another source at a path. */
  mount(path: string, source: Folder): void {
    this.#makeFolder(path).source = source;
  }

  #makeFolder(path: string): FolderNode {
    let folder = this.#root;
    for (const name of path.split("/").slice(1)) {
      let next = this.#get(folder, name);
      if (next === undefined) {
        next = this.#newFolder();
        folder.entries.set(name, next);
      }
      if (next.kind === "file") {
        throw new Error(`${path}: ${name} is a file`);
      }
      folder = next;
    }
    return folder;
  }

  #get(folder: FolderNode, name: string): FileNode | FolderNode | undefined {
    const known = folder.entries.get(name);
    if (known !== undefined || folder.removed.has(name)) {
      return known;
    }
    const entry = folder.source?.get(name);
    if (entry === undefined) {
      return undefined;
    }
    const node =
      entry.kind === "folder"
        ? this.#newFolder(entry)
        : this.#newFile({ load: entry.load, size: entry.size });
    folder.entries.set(name, node);
    return node;
  }

  find(path: string): FileNode | FolderNode | undefined {
    let node: FileNode | FolderNode | undefined = this.#root;
    for (const name of path.split("/")) {
      if (name !== "") {
        node = node?.kind === "folder" ? this.#get(node, name) : undefined;
      }
    }
    return node;
  }

  #findFolder(path: string): FolderNode | undefined {
    const node = this.find(path);
    return node?.kind === "folder" ? node : undefined;
  }

  /** The content of the file at a path, or undefined if there is none. */
  async read(path: string): Promise<Uint8Array | undefined> {
    const node = this.find(path);
    return node?.kind === "file" ? await loadFile(node) : undefined;
  }

  /** Creates an empty file, or empties the existing one. */
  create(path: string): FileNode | undefined {
    const { folder: parent, name } = splitPath(path);
    const folder = this.#findFolder(parent);
    if (folder === undefined) {
      return undefined;
    }
    const known = this.#get(folder, name);
    if (known?.kind === "folder") {
      return undefined;
    }
    const file = known ?? this.#newFile({});
    file.buffer = undefined;
    file.isShared = false;
    file.load = undefined;
    file.size = 0;
    folder.entries.set(name, file);
    this.#written.add(path);
    return file;
  }

  /** Adds a file at a path, and creates the folders that it needs. */
  add(path: string, content: Uint8Array): void {
    const { folder, name } = splitPath(path);
    this.#makeFolder(folder).entries.set(
      name,
      this.#newFile({ buffer: content, isShared: true, size: content.length })
    );
  }

  /** Writes into a file that is loaded. */
  write(path: string, file: FileNode, offset: number, bytes: Uint8Array): void {
    const end = offset + bytes.length;
    const size = Math.max(file.size, end);
    const capacity = file.buffer?.length ?? 0;
    if (file.buffer === undefined || end > capacity || file.isShared) {
      // The logs and the PDF grow in small pieces. Copying the whole file for
      // each piece would take longer and longer, so the buffer doubles instead.
      const buffer = new Uint8Array(
        end > capacity ? Math.max(end, capacity * 2, SMALLEST_BUFFER) : capacity
      );
      buffer.set(contentOf(file));
      file.buffer = buffer;
      file.isShared = false;
    }
    file.buffer.set(bytes, offset);
    file.size = size;
    this.#written.add(path);
  }

  remove(path: string): void {
    const { folder: parent, name } = splitPath(path);
    const folder = this.#findFolder(parent);
    folder?.entries.delete(name);
    folder?.removed.add(name);
    this.#written.delete(path);
  }

  /**
   * Moves a file. Returns false if the file or the target folder doesn't exist.
   */
  move(from: string, to: string): boolean {
    const file = this.find(from);
    const { folder: parent, name } = splitPath(to);
    const folder = this.#findFolder(parent);
    if (file?.kind !== "file" || folder === undefined) {
      return false;
    }
    this.remove(from);
    folder.entries.set(name, file);
    this.#written.add(to);
    return true;
  }

  /** The paths of the files that the programs have written. */
  get written(): ReadonlySet<string> {
    return this.#written;
  }
}
