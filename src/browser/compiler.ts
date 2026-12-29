import type { CompileResult } from "../build/compile";
import type { ProjectFile } from "../engine/folder";
import { canWait } from "../engine/run-program";
import type { ReleaseName } from "../store/release";
import type {
  FileMessage,
  FromWorker,
  JobMessage,
  LoadMessage,
  StartMessage,
  ToWorker,
} from "./messages";
import { messageOf } from "./messages";

export interface CompilerOptions {
  release: ReleaseName;
  /** The address of the store. */
  store: string;
}

export interface JobOptions {
  /** Stops the compile. */
  signal?: AbortSignal;
}

export interface BrowserCompileOptions extends JobOptions {
  /**
   * The files of the project, with the helper files of the last compile. Don't
   * change them while the compile runs.
   */
  project: ProjectFile[];
  /** The path of the main file, such as `main.tex`. */
  main: string;
  /** The date that `\today` prints, in UTC. */
  date?: Date;
}

export interface Compiler {
  /**
   * Downloads what every compile needs. If you don't call this, the first
   * compile does the same.
   */
  prepare: (options?: JobOptions) => Promise<void>;
  /**
   * Compiles a document. One compile runs at a time, and the next one waits. A
   * mistake in the document gives a normal result. This throws only if it can't
   * compile at all.
   */
  compile: (options: BrowserCompileOptions) => Promise<CompileResult>;
  /** Stops everything. You can't use the compiler after that. */
  close: () => void;
}

/** Whether this browser is new enough. */
export const isSupported = (): boolean => canWait;

const send = (
  worker: Worker,
  message: ToWorker,
  transfer: Transferable[] = []
): void => {
  worker.postMessage(message, transfer);
};

const startWorker = (settings: Omit<StartMessage, "type">): Worker => {
  const worker = new Worker(new URL("worker.ts", import.meta.url), {
    type: "module",
  });
  send(worker, { ...settings, type: "start" });
  return worker;
};

const loadFile = async (
  project: ProjectFile[],
  { path }: LoadMessage
): Promise<FileMessage> => {
  try {
    const file = project.find((candidate) => candidate.path === path);
    if (file === undefined) {
      throw new Error("it isn't in the project");
    }
    // The worker gets a copy, because the page may still need the content.
    const content = new Uint8Array(await file.load());
    return { content, path, type: "file" };
  } catch (error) {
    const message = `Couldn't load ${path}: ${messageOf(error)}`;
    return { error: message, path, type: "file" };
  }
};

type Answer = Extract<FromWorker, { type: "compiled" | "prepared" }>;

export const createCompiler = ({
  release,
  store,
}: CompilerOptions): Compiler => {
  const closing = new AbortController();
  let worker: Worker | undefined;

  const runJob = async (
    job: JobMessage,
    project: ProjectFile[],
    signal: AbortSignal
  ): Promise<Answer> => {
    worker ??= startWorker({ release, store });
    const current = worker;
    const { promise, reject, resolve } = Promise.withResolvers<Answer>();
    const done = new AbortController();
    const stop = (reason: unknown): void => {
      // Nothing else can stop a program that is running. The next job starts a
      // new worker, which finds all downloads in the cache.
      current.terminate();
      worker = undefined;
      reject(reason);
    };

    const receive = async (message: FromWorker): Promise<void> => {
      if (message.type === "load") {
        const file = await loadFile(project, message);
        send(current, file, "content" in file ? [file.content.buffer] : []);
      } else if (message.type === "failed") {
        reject(new Error(message.message));
      } else {
        resolve(message);
      }
    };
    const options = { signal: done.signal };
    current.addEventListener(
      "message",
      ({ data }: MessageEvent<FromWorker>) => {
        void receive(data);
      },
      options
    );
    current.addEventListener(
      "error",
      ({ message }) => {
        stop(new Error(`The compiler stopped: ${message}`));
      },
      options
    );
    signal.addEventListener(
      "abort",
      () => {
        stop(signal.reason);
      },
      options
    );

    send(current, job);
    try {
      return await promise;
    } finally {
      done.abort();
    }
  };

  /** Settles when every job so far has ended. */
  let last: Promise<unknown> = Promise.resolve();

  const addJob = async (
    job: JobMessage,
    project: ProjectFile[],
    { signal: stopSignal }: JobOptions
  ): Promise<Answer> => {
    const signals = [closing.signal, stopSignal];
    const signal = AbortSignal.any(signals.filter((one) => one !== undefined));
    const stopped = Promise.withResolvers<never>();
    const onAbort = (): void => {
      stopped.reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort);

    const previous = last;
    const run = async (): Promise<Answer> => {
      if (!isSupported()) {
        throw new Error("This browser is too old to compile LaTeX");
      }
      await Promise.race([previous, stopped.promise]);
      signal.throwIfAborted();
      return await runJob(job, project, signal);
    };
    const answer = run();
    // If somebody stops a job while it waits, its answer comes before the
    // earlier jobs have ended. The next job has to wait for all of them.
    last = Promise.allSettled([previous, answer]);
    try {
      return await answer;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  };

  return {
    close: () => {
      closing.abort(new Error("The compiler is closed"));
      worker?.terminate();
      worker = undefined;
    },
    compile: async ({ date, main, project, ...options }) => {
      const list = project.map(({ path, size }) => ({ path, size }));
      const job: JobMessage = { date, main, project: list, type: "compile" };
      const answer = await addJob(job, project, options);
      if (answer.type !== "compiled") {
        throw new TypeError("The worker did something else");
      }
      return answer.result;
    },
    prepare: async (options = {}) => {
      await addJob({ type: "prepare" }, [], options);
    },
  };
};
