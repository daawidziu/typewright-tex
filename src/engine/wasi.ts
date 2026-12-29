/**
 * The system functions that our programs import: WASI, preview 1. The programs
 * see only the files in a {@link FileSystem} and one fixed date, so the same
 * input gives the same output on every computer.
 */
import type { FileNode, FileSystem, FolderNode } from "./file-system";
import { contentOf, listFolder, loadFile, resolvePath } from "./file-system";

// Error numbers, file types, and flags from WASI's definition.
const SUCCESS = 0;
const EBADF = 8;
const EEXIST = 20;
const EINVAL = 28;
const EISDIR = 31;
const ENOENT = 44;
const ENOSYS = 52;
const ENOTDIR = 54;
const ENOTEMPTY = 55;
const ESPIPE = 70;

const CHARACTER_DEVICE = 2;
const DIRECTORY = 3;
const REGULAR_FILE = 4;

const OPEN_CREATE = 1;
const OPEN_DIRECTORY = 2;
const OPEN_EXCLUSIVE = 4;
const OPEN_TRUNCATE = 8;
const APPEND = 1;

const REALTIME_CLOCK = 0;
const EVERY_RIGHT = 0x1f_ff_ff_ffn;

const FROM_CURRENT = 1;
const FROM_END = 2;

/** The programs reach everything through one open folder, `/`. */
const ROOT = 3;

type Descriptor =
  | { kind: "input" }
  | { kind: "output" }
  | { kind: "folder"; node: FolderNode; path: string }
  | {
      kind: "file";
      node: FileNode;
      path: string;
      position: number;
      appends: boolean;
    };

const FILE_TYPES = {
  file: REGULAR_FILE,
  folder: DIRECTORY,
  input: CHARACTER_DEVICE,
  output: CHARACTER_DEVICE,
};

const hasFlag = (flags: number, flag: number): boolean =>
  // oxlint-disable-next-line no-bitwise -- WASI packs its flags into one number.
  (flags & flag) !== 0;

export interface WasiOptions {
  args: string[];
  environment: Record<string, string>;
  fileSystem: FileSystem;
  date: Date;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** One run of a program. */
export class Wasi {
  /** The files that the program read, as they were when it opened them. */
  readonly read = new Map<string, Uint8Array>();
  /** The paths where the program looked for a file and found none. */
  readonly missing = new Set<string>();
  /**
   * `proc_exit` throws this to end the program, after it has set the exit code.
   */
  readonly exit = new Error("The program has ended");
  exitCode = 0;
  /** The program's memory, once the program is loaded. */
  memory: WebAssembly.Memory | undefined;

  readonly #args: Uint8Array[];
  readonly #environment: Uint8Array[];
  readonly #fileSystem: FileSystem;
  readonly #nanoseconds: bigint;
  readonly #descriptors: Map<number, Descriptor>;
  readonly #outputDecoder = new TextDecoder();
  /**
   * The files that this run wrote. If the program reads one back, that isn't
   * input.
   */
  readonly #written = new Set<string>();
  #nextDescriptor = ROOT + 1;
  #output = "";

  constructor({ args, environment, fileSystem, date }: WasiOptions) {
    this.#args = args.map((arg) => encoder.encode(`${arg}\0`));
    this.#environment = Object.entries(environment).map(([name, value]) =>
      encoder.encode(`${name}=${value}\0`)
    );
    this.#fileSystem = fileSystem;
    this.#nanoseconds = BigInt(date.getTime()) * 1_000_000n;
    const root = fileSystem.find("/");
    if (root?.kind !== "folder") {
      throw new Error("The file system has no root");
    }
    this.#descriptors = new Map<number, Descriptor>([
      [0, { kind: "input" }],
      [1, { kind: "output" }],
      [2, { kind: "output" }],
      [ROOT, { kind: "folder", node: root, path: "/" }],
    ]);
  }

  /** Everything that the program printed. */
  get output(): string {
    return this.#output;
  }

  // The memory gets a new buffer when it grows, so don't keep a view of it.
  get #view(): DataView {
    return new DataView(this.#bytes(0).buffer);
  }

  #bytes(pointer: number, length?: number): Uint8Array<ArrayBuffer> {
    if (this.memory === undefined) {
      throw new Error("The program has no memory yet");
    }
    return new Uint8Array(this.memory.buffer, pointer, length);
  }

  /** The path of a file, from a folder and a name in the program's memory. */
  #path(folder: number, pointer: number, length: number): string | undefined {
    const descriptor = this.#descriptors.get(folder);
    return descriptor?.kind === "folder"
      ? resolvePath(
          descriptor.path,
          decoder.decode(this.#bytes(pointer, length))
        )
      : undefined;
  }

  #writeStrings(
    strings: Uint8Array[],
    pointers: number,
    buffer: number
  ): number {
    let position = buffer;
    for (const [index, string] of strings.entries()) {
      this.#view.setUint32(pointers + index * 4, position, true);
      this.#bytes(position, string.length).set(string);
      position += string.length;
    }
    return SUCCESS;
  }

  #writeSizes(strings: Uint8Array[], count: number, size: number): number {
    let total = 0;
    for (const string of strings) {
      total += string.length;
    }
    this.#view.setUint32(count, strings.length, true);
    this.#view.setUint32(size, total, true);
    return SUCCESS;
  }

  #writeStatus(pointer: number, node?: FileNode | FolderNode): number {
    const view = this.#view;
    this.#bytes(pointer, 64).fill(0);
    view.setBigUint64(pointer + 8, BigInt(node?.inode ?? 0), true);
    view.setUint8(pointer + 16, FILE_TYPES[node?.kind ?? "output"]);
    view.setBigUint64(pointer + 24, 1n, true);
    view.setBigUint64(
      pointer + 32,
      BigInt(node?.kind === "file" ? node.size : 0),
      true
    );
    for (const time of [40, 48, 56]) {
      view.setBigUint64(pointer + time, this.#nanoseconds, true);
    }
    return SUCCESS;
  }

  /** The pieces of memory that a read or a write uses. */
  #pieces(pointer: number, count: number): Uint8Array[] {
    const view = this.#view;
    return Array.from({ length: count }, (_, index) => {
      const piece = pointer + index * 8;
      return this.#bytes(
        view.getUint32(piece, true),
        view.getUint32(piece + 4, true)
      );
    });
  }

  #open(descriptor: Descriptor, result: number): number {
    this.#descriptors.set(this.#nextDescriptor, descriptor);
    this.#view.setUint32(result, this.#nextDescriptor, true);
    this.#nextDescriptor += 1;
    return SUCCESS;
  }

  /**
   * Opens a file or a folder. This is the only function that can return a
   * promise, because it loads the file.
   */
  #openPath(
    path: string,
    flags: number,
    appends: boolean,
    result: number
  ): number | Promise<number> {
    let node = this.#fileSystem.find(path);
    if (node?.kind === "folder") {
      return this.#open({ kind: "folder", node, path }, result);
    }
    const creates = hasFlag(flags, OPEN_CREATE);
    if (node === undefined && !creates) {
      this.missing.add(path);
      return ENOENT;
    }
    if (hasFlag(flags, OPEN_DIRECTORY)) {
      return ENOTDIR;
    }
    if (node !== undefined && creates && hasFlag(flags, OPEN_EXCLUSIVE)) {
      return EEXIST;
    }
    if (node === undefined || hasFlag(flags, OPEN_TRUNCATE)) {
      node = this.#fileSystem.create(path);
      if (node === undefined) {
        return ENOENT;
      }
      this.#written.add(path);
    }

    const file = node;
    const finish = (content: Uint8Array): number => {
      if (!this.#written.has(path) && !this.read.has(path)) {
        this.read.set(path, content);
        file.isShared = true;
      }
      return this.#open(
        { appends, kind: "file", node: file, path, position: 0 },
        result
      );
    };
    const content = loadFile(file);
    return content instanceof Uint8Array
      ? finish(content)
      : content.then(finish);
  }

  /** The functions, under the names that WebAssembly programs import. */
  readonly imports = {
    args_get: (pointers: number, buffer: number): number =>
      this.#writeStrings(this.#args, pointers, buffer),

    args_sizes_get: (count: number, size: number): number =>
      this.#writeSizes(this.#args, count, size),

    clock_time_get: (
      clock: number,
      _precision: bigint,
      result: number
    ): number => {
      const time =
        clock === REALTIME_CLOCK
          ? this.#nanoseconds
          : BigInt(Math.round(performance.now() * 1_000_000));
      this.#view.setBigUint64(result, time, true);
      return SUCCESS;
    },

    environ_get: (pointers: number, buffer: number): number =>
      this.#writeStrings(this.#environment, pointers, buffer),

    environ_sizes_get: (count: number, size: number): number =>
      this.#writeSizes(this.#environment, count, size),

    fd_close: (number: number): number =>
      this.#descriptors.delete(number) ? SUCCESS : EBADF,

    fd_fdstat_get: (number: number, result: number): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor === undefined) {
        return EBADF;
      }
      const view = this.#view;
      const appends = descriptor.kind === "file" && descriptor.appends;
      view.setUint8(result, FILE_TYPES[descriptor.kind]);
      view.setUint16(result + 2, appends ? APPEND : 0, true);
      view.setBigUint64(result + 8, EVERY_RIGHT, true);
      view.setBigUint64(result + 16, EVERY_RIGHT, true);
      return SUCCESS;
    },

    fd_fdstat_set_flags: (): number => ENOSYS,

    fd_filestat_get: (number: number, result: number): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor === undefined) {
        return EBADF;
      }
      return this.#writeStatus(
        result,
        "node" in descriptor ? descriptor.node : undefined
      );
    },

    fd_prestat_dir_name: (
      number: number,
      pointer: number,
      length: number
    ): number => {
      if (number !== ROOT) {
        return EBADF;
      }
      this.#bytes(pointer, length).set(encoder.encode("/"));
      return SUCCESS;
    },

    fd_prestat_get: (number: number, result: number): number => {
      if (number !== ROOT) {
        return EBADF;
      }
      this.#view.setUint32(result, 0, true);
      this.#view.setUint32(result + 4, 1, true);
      return SUCCESS;
    },

    fd_read: (
      number: number,
      pieces: number,
      count: number,
      result: number
    ): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor?.kind === "folder") {
        return EISDIR;
      }
      if (descriptor === undefined || descriptor.kind === "output") {
        return EBADF;
      }
      let total = 0;
      if (descriptor.kind === "file") {
        const content = contentOf(descriptor.node);
        for (const piece of this.#pieces(pieces, count)) {
          const { position } = descriptor;
          const bytes = content.subarray(position, position + piece.length);
          piece.set(bytes);
          descriptor.position += bytes.length;
          total += bytes.length;
        }
      }
      this.#view.setUint32(result, total, true);
      return SUCCESS;
    },

    fd_readdir: (
      number: number,
      buffer: number,
      length: number,
      start: bigint,
      result: number
    ): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor?.kind !== "folder") {
        return EBADF;
      }
      const names = listFolder(descriptor.node);
      let used = 0;
      for (const [index, name] of names.entries()) {
        const node = this.#fileSystem.find(resolvePath(descriptor.path, name));
        if (index < Number(start) || node === undefined || used === length) {
          continue;
        }
        const encoded = encoder.encode(name);
        const entry = new Uint8Array(24 + encoded.length);
        const view = new DataView(entry.buffer);
        view.setBigUint64(0, BigInt(index + 1), true);
        view.setBigUint64(8, BigInt(node.inode), true);
        view.setUint32(16, encoded.length, true);
        view.setUint8(20, FILE_TYPES[node.kind]);
        entry.set(encoded, 24);
        // If an entry doesn't fit, the program sees that it is cut off and asks
        // again.
        const fitting = entry.subarray(0, length - used);
        this.#bytes(buffer + used, fitting.length).set(fitting);
        used += fitting.length;
      }
      this.#view.setUint32(result, used, true);
      return SUCCESS;
    },

    fd_seek: (
      number: number,
      offset: bigint,
      from: number,
      result: number
    ): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor?.kind !== "file") {
        return descriptor === undefined ? EBADF : ESPIPE;
      }
      let position = Number(offset);
      if (from === FROM_CURRENT) {
        position += descriptor.position;
      } else if (from === FROM_END) {
        position += descriptor.node.size;
      }
      if (position < 0) {
        return EINVAL;
      }
      descriptor.position = position;
      this.#view.setBigUint64(result, BigInt(position), true);
      return SUCCESS;
    },

    fd_tell: (number: number, result: number): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor?.kind !== "file") {
        return descriptor === undefined ? EBADF : ESPIPE;
      }
      this.#view.setBigUint64(result, BigInt(descriptor.position), true);
      return SUCCESS;
    },

    fd_write: (
      number: number,
      pieces: number,
      count: number,
      result: number
    ): number => {
      const descriptor = this.#descriptors.get(number);
      if (descriptor?.kind !== "file" && descriptor?.kind !== "output") {
        return EBADF;
      }
      let total = 0;
      for (const piece of this.#pieces(pieces, count)) {
        if (descriptor.kind === "output") {
          this.#output += this.#outputDecoder.decode(piece, { stream: true });
        } else {
          const { appends, node, path } = descriptor;
          const position = appends ? node.size : descriptor.position;
          this.#fileSystem.write(path, node, position, piece);
          descriptor.position = position + piece.length;
        }
        total += piece.length;
      }
      this.#view.setUint32(result, total, true);
      return SUCCESS;
    },

    path_filestat_get: (
      folder: number,
      _flags: number,
      pointer: number,
      length: number,
      result: number
    ): number => {
      const path = this.#path(folder, pointer, length);
      if (path === undefined) {
        return EBADF;
      }
      const node = this.#fileSystem.find(path);
      if (node === undefined) {
        this.missing.add(path);
        return ENOENT;
      }
      return this.#writeStatus(result, node);
    },

    path_open: (
      folder: number,
      _lookupFlags: number,
      pointer: number,
      length: number,
      flags: number,
      _rights: bigint,
      _inheritedRights: bigint,
      fileFlags: number,
      result: number
    ): number | Promise<number> => {
      const path = this.#path(folder, pointer, length);
      return path === undefined
        ? EBADF
        : this.#openPath(path, flags, hasFlag(fileFlags, APPEND), result);
    },

    // There are no links.
    path_readlink: (): number => EINVAL,

    path_remove_directory: (
      folder: number,
      pointer: number,
      length: number
    ): number => {
      const path = this.#path(folder, pointer, length);
      const node = path === undefined ? path : this.#fileSystem.find(path);
      if (path === undefined || node === undefined) {
        return ENOENT;
      }
      if (node.kind === "file") {
        return ENOTDIR;
      }
      if (listFolder(node).length > 0) {
        return ENOTEMPTY;
      }
      this.#fileSystem.remove(path);
      return SUCCESS;
    },

    path_rename: (
      fromFolder: number,
      fromPointer: number,
      fromLength: number,
      toFolder: number,
      toPointer: number,
      toLength: number
    ): number => {
      const from = this.#path(fromFolder, fromPointer, fromLength);
      const to = this.#path(toFolder, toPointer, toLength);
      if (from === undefined || to === undefined) {
        return EBADF;
      }
      if (!this.#fileSystem.move(from, to)) {
        return ENOENT;
      }
      this.#written.add(to);
      return SUCCESS;
    },

    path_unlink_file: (
      folder: number,
      pointer: number,
      length: number
    ): number => {
      const path = this.#path(folder, pointer, length);
      const node = path === undefined ? path : this.#fileSystem.find(path);
      if (path === undefined || node === undefined) {
        return ENOENT;
      }
      if (node.kind === "folder") {
        return EISDIR;
      }
      this.#fileSystem.remove(path);
      return SUCCESS;
    },

    // Only sleeping needs this, and the programs never sleep.
    poll_oneoff: (): number => ENOSYS,

    proc_exit: (code: number): never => {
      this.exitCode = code;
      throw this.exit;
    },
  };
}
