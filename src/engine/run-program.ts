/** Runs one of our programs from its start to its end. */
import type { FileSystem } from "./file-system";
import { Wasi } from "./wasi";

export interface ProgramOptions {
  module: WebAssembly.Module;
  /** The program's own name, then its arguments. */
  args: [name: string, ...args: string[]];
  environment: Record<string, string>;
  fileSystem: FileSystem;
  date: Date;
}

export interface ProgramResult {
  exitCode: number;
  /** Everything that the program printed. */
  output: string;
  /** The files that it read, as they were when it opened them. */
  read: ReadonlyMap<string, Uint8Array>;
  /** The paths where it looked for a file and found none. */
  missing: ReadonlySet<string>;
}

type OpenFile = Wasi["imports"]["path_open"];

/**
 * JSPI, the part of WebAssembly that lets a program wait for a promise.
 * TypeScript has no types for it yet.
 */
interface PromiseIntegration {
  Suspending: new (call: OpenFile) => () => number;
  promising: (start: () => void) => () => Promise<void>;
}

const hasPromiseIntegration = (api: object): api is PromiseIntegration =>
  "Suspending" in api && "promising" in api;

const api: object = WebAssembly;
const jspi = hasPromiseIntegration(api) ? api : undefined;

/** Whether programs can wait for a file in this browser or runtime. */
export const canWait = jspi !== undefined;

/** Without JSPI, a program can still run if every file loads at once. */
const withoutWaiting =
  (open: OpenFile) =>
  (...args: Parameters<OpenFile>): number => {
    const result = open(...args);
    if (typeof result !== "number") {
      throw new TypeError("A program can only wait for a file with JSPI");
    }
    return result;
  };

/** What our programs export. */
interface Program {
  memory: WebAssembly.Memory;
  _start: () => void;
}

const isProgram = (exports: object): exports is Program =>
  "memory" in exports && "_start" in exports;

export const runProgram = async ({
  module,
  ...options
}: ProgramOptions): Promise<ProgramResult> => {
  const wasi = new Wasi(options);
  const { path_open: open } = wasi.imports;
  const { exports } = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: {
      ...wasi.imports,
      path_open: jspi ? new jspi.Suspending(open) : withoutWaiting(open),
    },
  });
  if (!isProgram(exports)) {
    throw new TypeError("This module isn't a WASI program");
  }
  wasi.memory = exports.memory;

  try {
    await (jspi
      ? jspi.promising(exports._start)()
      : Promise.try(exports._start));
  } catch (error) {
    if (error !== wasi.exit) {
      throw error;
    }
  }
  const { exitCode, missing, output, read } = wasi;
  return { exitCode, missing, output, read };
};
